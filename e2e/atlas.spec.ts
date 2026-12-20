import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { PerspectiveCamera, Vector3 } from "three";

const read = (page: Page) => page.evaluate(() => window.__ATLAS__?.read());
async function ready(page: Page) {
  await expect.poll(async () => {
    return page.evaluate(() => {const value=window.__ATLAS__?.read();return Boolean(value?.state?.committed && !value.state.pending && !value.state.error);});
  }, { timeout: 25000 }).toBe(true);
}
async function capture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: false });
  await info.attach(name, { path, contentType: "image/png" });
}
async function select(page: Page, name: string, id: string) {
  await page.getByRole("navigation", { name: "示例认知路线" }).getByRole("button", { name, exact: true }).click();
  await expect.poll(async () => page.evaluate(() => window.__ATLAS__?.read().state?.committed?.context.intent.selectedNodeId)).toBe(id);
  await ready(page);
}
async function focusVisible(page: Page) {
  const value = await read(page);
  const frame = value!.state!.committed!;
  const rect = (await page.getByTestId("atlas-world").boundingBox())!;
  const c = value!.camera;
  const camera = new PerspectiveCamera(46, rect.width / rect.height, .1, 10000);
  camera.position.set(c.position.x, c.position.y, c.position.z);
  camera.up.set(c.up.x, c.up.y, c.up.z);
  camera.lookAt(c.target.x, c.target.y, c.target.z);
  camera.updateMatrixWorld();
  const required = new Set([...frame.context.intent.contextLandmarkIds,
    ...frame.projection.graph.bridges.flatMap(b => {
      const edge = frame.projection.graph.edges.find(e => e.id === b.edgeId)!;
      return [edge.sourceId, edge.targetId];
    })]);
  for (const id of required) {
    const p = frame.context.committedLayout.canonical.positions[id]!;
    const projected = new Vector3(p.x, p.y, p.z).project(camera);
    expect(Math.abs(projected.x), `${id} horizontal viewport`).toBeLessThan(.93);
    expect(Math.abs(projected.y), `${id} vertical viewport`).toBeLessThan(.93);
    expect(projected.z).toBeGreaterThan(-1);
    expect(projected.z).toBeLessThan(1);
  }
  const inspector = page.getByTestId("atlas-inspector");
  const panel = await inspector.count() ? await inspector.boundingBox() : null;
  if (panel) expect(rect.x + rect.width <= panel.x + 1 || rect.y + rect.height <= panel.y + 1).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test.afterEach(async ({ page }, info) => {
  const value = await read(page).catch(() => undefined);
  await info.attach("actual-state", { body: JSON.stringify(value ?? null, null, 2), contentType: "application/json" });
});

test("真实三维、跨域关系、来源与返回", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/atlas");
  await ready(page);
  await expect(page.locator("canvas")).toHaveCount(1);
  await capture(page, info, "overview");
  await select(page, "英语", "node-english");
  const english = (await read(page))!.state!.committed!.context;
  await focusVisible(page);
  await select(page, "航海英语", "node-sea-english");
  await focusVisible(page);
  for (const id of ["node-english", "node-sea-english", "node-sea-career"]) {
    await expect(page.locator(`[data-atlas-node="${id}"]`)).toBeVisible();
  }
  const bridge = (await read(page))!.state!.committed!.projection.graph.edges.find(e => e.id === "edge-00002");
  expect(bridge).toMatchObject({ sourceId: "node-sea-english", targetId: "node-sea-career", relationType: "supports" });
  await capture(page, info, "bridge");
  // This fixture has edge evidence, not node evidence. Open that exact edge;
  // unrelated adjacent evidence must never be presented as the node's source.
  await page.getByRole("button", { name: "查看关系依据：航海英语 → 航海职业", exact: true }).click();
  await expect(page.getByTestId("atlas-inspector")).toContainText("原始记录");
  await expect(page.getByTestId("atlas-inspector")).toContainText("Synthetic");
  await expect(page.getByTestId("atlas-inspector")).toContainText("evidence-edge-00002");
  await capture(page, info, "evidence");
  await page.getByRole("button", { name: "返回上一上下文" }).click();
  await ready(page);
  expect((await read(page))!.state!.committed!.context).toEqual(english);
  await select(page, "航海职业", "node-sea-career");
  await focusVisible(page);
  await capture(page, info, "career");
  await page.getByRole("button", { name: "总览", exact: true }).click();
  await ready(page);
  await expect.poll(async () => page.evaluate(() => window.__ATLAS__!.read().state!.committed!.context.intent.selectedNodeId)).toBe(null);
  expect(errors).toEqual([]);
});

test("连续点击、动画中返回、面板变化与空搜索", async ({ page }, info) => {
  await page.goto("/atlas"); await ready(page);
  await select(page, "英语", "node-english");
  const nav = page.getByRole("navigation", { name: "示例认知路线" });
  await nav.getByRole("button", { name: "航海英语", exact: true }).click();
  await nav.getByRole("button", { name: "航海职业", exact: true }).click();
  await expect.poll(async () => page.evaluate(() => window.__ATLAS__?.read().state?.committed?.context.intent.selectedNodeId)).toBe("node-sea-career");
  await ready(page);
  const depth = (await read(page))!.state!.backDepth;
  // Observe and return in the browser's own clock, so a slow runner cannot miss
  // the short pending interval and turn this into an after-commit Back test.
  const returnedDuringTransition=page.evaluate(()=>new Promise<boolean>(resolve=>{
    const started=performance.now();const timer=setInterval(()=>{
      if(window.__ATLAS__?.read().state?.pending){clearInterval(timer);document.querySelector<HTMLButtonElement>('[aria-label="返回上一上下文"]')!.click();resolve(true);}
      else if(performance.now()-started>10000){clearInterval(timer);resolve(false);}
    },5);
  }));
  // Selection intentionally retains the eye. The explicit approach action is
  // the camera transition whose cancellation this assertion needs to observe.
  await page.getByRole("button", { name: "靠近此节点", exact: true }).click();
  expect(await returnedDuringTransition).toBe(true);
  await ready(page);
  expect((await read(page))!.state!.backDepth).toBe(depth - 1);
  await page.getByRole("button", { name: "关闭详情" }).click();
  await page.getByRole("button", { name: "重新取景", exact: true }).click();
  await focusVisible(page);
  await page.getByLabel("搜索节点").fill("完全不存在的记录");
  await expect(page.getByText("没有匹配的节点。试试「英语」或「职业」。")).toBeVisible();
  await page.getByLabel("搜索节点").fill("English");
  await page.getByLabel("搜索节点").press("Enter");
  await ready(page);
  await expect.poll(async () => page.evaluate(() => window.__ATLAS__?.read().state?.committed?.context.intent.selectedNodeId)).toBe("node-english");
  await capture(page, info, "interaction");
});

test("缩放累积、拖动不误选、减少动效", async ({ page }, info) => {
  await page.goto("/atlas"); await ready(page);
  const before = (await read(page))!.camera;
  await page.getByRole("button", { name: "拉近", exact: true }).click();
  const once = (await read(page))!.camera;
  await page.getByRole("button", { name: "拉近", exact: true }).click();
  const twice = (await read(page))!.camera;
  // Steps follow actual scene depth: approaching makes the next step finer.
  // The old fixed world-distance assertion contradicts adaptive navigation.
  const step=(a:typeof before,b:typeof before)=>Math.hypot(b.position.x-a.position.x,b.position.y-a.position.y,b.position.z-a.position.z);
  expect(step(before,once)).toBeGreaterThan(0);
  expect(step(once,twice)).toBeGreaterThan(0);
  expect(step(once,twice)).toBeLessThan(step(before,once));
  for (const axis of ['x','y','z'] as const) {
    expect(twice.target[axis]-twice.position[axis]).toBeCloseTo(before.target[axis]-before.position[axis]);
  }
  expect(twice.position).not.toEqual(before.position);
  const world = (await page.getByTestId("atlas-world").boundingBox())!;
  const selection = (await read(page))!.state!.committed!.context.intent.selectedNodeId;
  await page.mouse.move(world.x + world.width * .45, world.y + world.height * .7);
  await page.mouse.down();
  await page.mouse.move(world.x + world.width * .45 + 70, world.y + world.height * .7 + 20, { steps: 6 });
  await page.mouse.up();
  expect((await read(page))!.state!.committed!.context.intent.selectedNodeId).toBe(selection);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await select(page, "航海英语", "node-sea-english");
  // Selection retains the manually turned eye; explicit approach performs fit.
  const generation=(await read(page))!.state!.committed!.generation;
  await page.getByRole("button", {name:"靠近此节点",exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>{const s=window.__ATLAS__!.read().state;return !s?.pending&&(s?.committed?.generation??0); })).toBeGreaterThan(generation);
  await ready(page);
  await focusVisible(page);
  await capture(page, info, "reduced-motion");
});

test("WebGL创建失败时保留文字关系与来源", async ({ page }, info) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: function (kind: string, ...args: unknown[]) {
      if (kind.startsWith("webgl")) return null;
      return Reflect.apply(original, this, [kind, ...args]);
    } });
  });
  await page.goto("/atlas");
  await expect(page.getByRole("heading", { name: "文字浏览仍然可用" })).toBeVisible();
  await ready(page);
  await select(page, "航海英语", "node-sea-english");
  await expect(page.getByTestId("atlas-inspector")).toContainText("航海职业");
  await capture(page, info, "webgl-fallback");
});

test("固定五秒RAF观测与视口变化", async ({ page }, info) => {
  await page.goto("/atlas"); await ready(page);
  await select(page, "航海英语", "node-sea-english");
  const sample = await page.evaluate(() => new Promise<{ frames: number; elapsed: number; p95: number }>(resolve => {
    const start = performance.now(), intervals: number[] = [];
    let previous = start;
    const step = (now: number) => {
      intervals.push(now - previous); previous = now;
      if (now - start < 5000) requestAnimationFrame(step);
      else { const sorted = [...intervals].sort((a, b) => a - b); resolve({ frames: intervals.length, elapsed: now - start, p95: sorted[Math.floor(sorted.length * .95)]! }); }
    };
    requestAnimationFrame(step);
  }));
  await info.attach("raf-observation-not-gpu-benchmark", { body: JSON.stringify(sample), contentType: "application/json" });
  expect(sample.frames).toBeGreaterThan(0);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: size.height - 80 });
  await page.getByRole("button", { name: "重新取景", exact: true }).click();
  await focusVisible(page);
  await capture(page, info, "resized");
});
