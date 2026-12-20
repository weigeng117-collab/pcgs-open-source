import { PerspectiveCamera, Raycaster, Vector2 } from "three";
import type { InstancedMesh } from "three";
import type { CameraState } from "@/contracts";
import { contextIds, projection, radiusFor, SAFETY } from "@/modules/interaction/spike/context-fit";
import type { SpikeRenderFrame } from "./renderer-adapter";
import { clearOfUi, contained, overlaps, type Rect, type ViewportEvidence } from "./viewport-evidence";
export { overlaps, type Rect } from "./viewport-evidence";

export type ScreenEvidence = {
  time: number; camera: CameraState; moving: boolean; focus: string | null;
  width: number; height: number;
  viewport: ViewportEvidence; canvasReadable: boolean; viewportReadable: boolean;
  nodes: Array<{ id: string; dataExists: boolean; x: number; y: number; radiusPx: number; inFrustum: boolean; label: Rect | null; labelInside: boolean; unobscured: number; clientX:number;clientY:number;labelClient:Rect|null;sphereInViewport:boolean;labelInViewport:boolean;uiUnobscured:boolean }>;
  bridgeScreen: Rect[]; bridgeInViewport: boolean;
  labelsDisjoint: boolean; bridgeDataExists: boolean; bridgeInside: boolean; bridgeUnobscured: number; readable: boolean;
};

export function inspectScreen(frame: SpikeRenderFrame, camera: PerspectiveCamera, mesh: InstancedMesh, width: number, height: number,
  labels: Map<string, Rect>, moving: boolean, viewport: ViewportEvidence): ScreenEvidence {
  camera.updateMatrixWorld(); mesh.updateMatrixWorld();
  const ray = new Raycaster();
  const sampleId = (x: number, y: number) => {
    ray.setFromCamera(new Vector2(x / width * 2 - 1, 1 - y / height * 2), camera);
    const hit = ray.intersectObject(mesh, false)[0];
    return hit?.instanceId === undefined ? null : frame.graph.nodes[hit.instanceId]?.id ?? null;
  };
  const nodes = contextIds(frame.view.focusNodeId).map((id) => {
    const p = frame.layout.positions[id];
    const screen = projection(p ?? { x: 0, y: 0, z: 0 }, radiusFor(id, frame.view.focusNodeId), camera, width, height);
    const label = labels.get(id) ?? null;
    const clientX=viewport.host.x+screen.x, clientY=viewport.host.y+screen.y;
    const sphere={x:clientX-screen.radiusPx,y:clientY-screen.radiusPx,width:screen.radiusPx*2,height:screen.radiusPx*2};
    const labelClient=label?{...label,x:label.x+viewport.host.x,y:label.y+viewport.host.y}:null;
    const r = screen.radiusPx * 0.4;
    const hits = [[0,0],[r,0],[-r,0],[0,r],[0,-r]].filter(([dx=0,dy=0]) => sampleId(screen.x+dx,screen.y+dy) === id).length;
    return { id, dataExists: Boolean(p && frame.graph.nodes.some((n) => n.id === id)), ...screen, label,clientX,clientY,labelClient,
      sphereInViewport:contained(sphere,viewport.safe),labelInViewport:Boolean(labelClient && contained(labelClient,viewport.safe)),uiUnobscured:clearOfUi(sphere,viewport) && Boolean(labelClient && clearOfUi(labelClient,viewport)),
      labelInside: Boolean(label && label.x >= SAFETY && label.y >= SAFETY && label.x+label.width <= width-SAFETY && label.y+label.height <= height-SAFETY), unobscured: hits/5 };
  });
  const labelsDisjoint = nodes.every((n,i) => nodes.slice(i+1).every((other) => !n.label || !other.label || !overlaps(n.label,other.label)));
  const source = frame.layout.positions["node-sea-english"];
  const target = frame.layout.positions["node-sea-career"];
  const edge = frame.graph.edges.find((e) => e.sourceId === "node-sea-english" && e.targetId === "node-sea-career");
  const bridgeDataExists = Boolean(edge && frame.graph.bridges.some((b) => b.edgeId === edge.id));
  let clear = 0; let inside = true;
  const bridgeScreen:Rect[]=[];
  if (source && target) for (let i=1;i<10;i++) {
    const t=i/10;
    const screen=projection({x:source.x+(target.x-source.x)*t,y:source.y+(target.y-source.y)*t,z:source.z+(target.z-source.z)*t},0,camera,width,height);
    inside &&= screen.inFrustum;
    bridgeScreen.push({x:viewport.host.x+screen.x-1,y:viewport.host.y+screen.y-1,width:2,height:2});
    const hit=sampleId(screen.x,screen.y);
    if (hit === null || hit === "node-sea-english" || hit === "node-sea-career") clear++;
  }
  const bridgeUnobscured=clear/9;
  const bridgeInside=Boolean(source && target && inside);
  const targetPoint=frame.view.camera.target;
  const bridgeInViewport=bridgeScreen.length===9 && bridgeScreen.every(rect=>contained(rect,viewport.safe) && clearOfUi(rect,viewport));
  const canvasReadable=nodes.every((n)=>n.dataExists && n.inFrustum && n.labelInside && n.unobscured>=0.8) && labelsDisjoint && bridgeDataExists && bridgeInside && bridgeUnobscured>=0.8;
  const viewportReadable=nodes.every(n=>n.sphereInViewport && n.labelInViewport && n.uiUnobscured) && bridgeInViewport;
  return { time: performance.now(), camera: {position:{x:camera.position.x,y:camera.position.y,z:camera.position.z},target:{...targetPoint},up:{x:camera.up.x,y:camera.up.y,z:camera.up.z}}, moving,
    focus:frame.view.focusNodeId,width,height,nodes,labelsDisjoint,bridgeDataExists,bridgeInside,bridgeUnobscured,
    viewport,bridgeScreen,bridgeInViewport,canvasReadable,viewportReadable,readable:canvasReadable && viewportReadable };
}
