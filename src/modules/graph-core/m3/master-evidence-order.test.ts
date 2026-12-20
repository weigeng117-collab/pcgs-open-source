import { expect, it } from "vitest";
import { fixture, requestFor } from "./fixtures";
import { prepareProjectionSource } from "./index";

it("same content identity accepts projection across evidenceIds permutations", async () => {
  const a = fixture("F3");
  a.evidence.push({ ...a.evidence[0]!, id: "ev-extra" });
  a.edges[0]!.evidenceIds.push("ev-extra");
  const b = structuredClone(a);
  b.edges[0]!.evidenceIds.reverse();
  const sa = await prepareProjectionSource(a);
  const sb = await prepareProjectionSource(b);
  const request = requestFor(sa);
  const pa = await sa.project(request);
  const pb = await sb.project(request);
  expect(sa.contentDigest).toBe(sb.contentDigest);
  expect(pa.status).toBe("success");
  expect(pb.status).toBe("success");
  if (pa.status !== "success" || pb.status !== "success") return;
  expect(pa.identity).toEqual(pb.identity);
  expect.soft(pb).toEqual(pa);
  expect(await sb.validate(request, pa)).toEqual({ ok: true });
});
