import {expect,it} from "vitest";
import {createPolicyRegistry} from "./index";
import {registration,setup,projected} from "./fixtures.test-support";

it("MASTER: unsupported explicit anchor key must not disappear into a valid default policy",async()=>{
  const base=await createPolicyRegistry([registration()]);
  const input=registration();
  input.config.coordinate.nodeAnchors=Object.fromEntries([["__proto__",["not-a-member"]]]);
  let registry;
  // Explicit rejection is acceptable under TD-010; silently forgetting configuration is not.
  try {registry=await createPolicyRegistry([input]);} catch {return;}
  const entry=registry.resolve("m3-v1");
  expect.soft(Object.hasOwn(entry.config.coordinate.nodeAnchors,"__proto__")).toBe(true);
  expect.soft(entry.digest).not.toBe(base.resolve("m3-v1").digest);
  const s=await setup(undefined,undefined,registry),p=await projected(s);
  expect((await s.adapter.layout(p.request,p.projection)).status).toBe("failed");
});
