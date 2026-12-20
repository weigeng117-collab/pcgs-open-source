import { describe,expect,it } from "vitest";
import { readFileSync } from "node:fs";
import examples from "../../docs/milestones/M3-contract/EXAMPLES.json";
import * as contracts from "./index";
import { validateGraph } from "@/modules/layout/basic/foundation";
import { validateInput } from "@/modules/rendering/basic/input";
import { createMockInput } from "@/app/graph/mock-input";

describe("ADR0008 exact additive schemas",()=>{
 it("implements the approved schema block without editing old declarations",()=>{
  const draft=readFileSync("docs/milestones/M3-contract/CONTRACT_DRAFT.md","utf8").replace(/\r\n/g,"\n").match(/```typescript\n([\s\S]*?)\n```/)![1]!;
  expect(readFileSync("src/contracts/m3.ts","utf8").replace(/\r\n/g,"\n").trim()).toBe(draft.trim());
  expect(contracts.CONTRACT_VERSION).toBe("0.1");
 });
 it("all approved request/result/layout/context examples parse through production exports",()=>{
  contracts.M3ProjectionRequestSchema.parse(examples.request);
  contracts.M3ProjectionResultSchema.parse(examples.projection);
  contracts.M3ProjectionResultSchema.parse(examples.budgetConflict);
  contracts.M3ProjectionResultSchema.parse(examples.invalidInput);
  contracts.M3LayoutResultSchema.parse(examples.layout);
  contracts.M3NavigationContextSchema.parse(examples.context);
 });
 it("rejects mixed branches, unknown fields, missing context and invalid counts",()=>{
  expect(contracts.M3ProjectionResultSchema.safeParse(examples.invalidMixedBranch).success).toBe(false);
  expect(contracts.M3ProjectionRequestSchema.safeParse({...examples.request,extra:true}).success).toBe(false);
  const context=structuredClone(examples.context) as Record<string,unknown>;delete context.intent;
  expect(contracts.M3NavigationContextSchema.safeParse(context).success).toBe(false);
  for(const budget of [{device:"mobile",entities:121,drawnEdges:0,witnessEdges:0,labels:0},
   {device:"desktop",entities:180,drawnEdges:-1,witnessEdges:0,labels:0},
   {device:"mobile",entities:120,drawnEdges:0,witnessEdges:0,labels:36}])
   expect(contracts.M3BudgetSchema.safeParse(budget).success).toBe(false);
 });
 it("static over-cap cannot pretend settled and finite coordinates are mandatory",()=>{
  const layout=structuredClone(examples.layout);
  expect(contracts.M3ProjectedLayoutSchema.safeParse({...layout,motion:{mode:"static",reason:"local-cap-exceeded",localSize:14}}).success).toBe(true);
  for(const motion of [{mode:"settled",localSize:14,ticks:8},{mode:"static",reason:"local-cap-exceeded",localSize:13},{mode:"static",reason:"initial",localSize:2}])
   expect(contracts.M3ProjectedLayoutSchema.safeParse({...layout,motion}).success).toBe(false);
  layout.supernodePositions.A.x=Infinity;expect(contracts.M3ProjectedLayoutSchema.safeParse(layout).success).toBe(false);
 });
 it("keeps old history and old renderer/layout SuperNode rejection intact",()=>{
  const f=createMockInput("m3-schema-regression",false).frame;
  contracts.FocusHistoryEntrySchema.parse({focusNodeId:null,lod:1,camera:f.view.camera});
  expect(contracts.M3NavigationContextSchema.safeParse({focusNodeId:null,lod:1,camera:f.view.camera}).success).toBe(false);
  f.graph.supernodes=[{id:"community",communityId:"community",title:"社区",memberCount:1,importance:1}];
  expect(()=>validateGraph(f.graph)).toThrow("supernodes");
  expect(()=>validateInput(f.graph,f.layout,f.view,f.presentation)).toThrow("不支持聚合节点");
 });
});
