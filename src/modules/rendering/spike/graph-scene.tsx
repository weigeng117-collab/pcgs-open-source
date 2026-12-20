"use client";

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { BufferGeometry, Color, InstancedMesh, Material, Matrix4, PerspectiveCamera } from "three";
import type { CameraState } from "@/contracts";
import { InterruptibleCameraTransition, orbitCamera } from "@/modules/interaction/spike/camera-transition";
import { contextIds, fitContext, LABEL_HEIGHT, LABEL_WIDTH, PATH_IDS, projection, radiusFor } from "@/modules/interaction/spike/context-fit";
import { isPickGesture } from "@/modules/interaction/spike/pointer-intent";
import type { SpikeRenderFrame } from "./renderer-adapter";
import { displayNodeName } from "./fixture";
import { own } from "./lifecycle";
import { inspectScreen, type Rect, type ScreenEvidence } from "./screen-evidence";
import { FramePerformanceCollector, type PerformanceSample } from "./performance-monitor";
import { measureViewport, type ViewportEvidence } from "./viewport-evidence";

const observed = new WeakSet<object>();
function observe(object: BufferGeometry | Material | InstancedMesh | null) {
  if (!object || observed.has(object)) return;
  observed.add(object);
  const release = own(object instanceof BufferGeometry ? "geometry" : object instanceof Material ? "material" : "instances");
  if (object instanceof InstancedMesh) object.addEventListener("dispose", release);
  else if (object instanceof BufferGeometry) object.addEventListener("dispose", release);
  else object.addEventListener("dispose", release);
}
export type TraceSample = { time: number; camera: CameraState; moving: boolean; focus: string | null; viewport: ViewportEvidence };
type Diagnostics = { evidence: ScreenEvidence | null; goal: CameraState | null; trace: TraceSample[]; screens: ScreenEvidence[]; recording: boolean; gpu: () => { geometries: number; textures: number; subscribers: number }; };
const diagnostics: Diagnostics = { evidence: null, goal: null, trace: [], screens: [], recording: false, gpu: () => ({geometries: 0, textures: 0, subscribers: 0}) };
let legacyCamera: (()=>void) | null = null;
export function reproduceLegacyCamera() {if(!legacyCamera)throw new Error("场景尚未就绪");legacyCamera();}
export function sceneDiagnostics() { return { ...diagnostics, gpu: diagnostics.gpu() }; }
export function recordTrajectory(recording: boolean) {
  diagnostics.recording = recording;
  if (recording) { diagnostics.trace = []; diagnostics.screens = []; }
}
export type SpikeSceneHandle = { beginMeasurement(): void; endMeasurement(simulatedNodes: number): PerformanceSample; };
type Props = { frame: SpikeRenderFrame; reducedMotion: boolean; onPick(id: string): void; onCameraChange(camera: CameraState): void };

function SceneContent({ frame, reducedMotion, onPick, onCameraChange, host, collector, orbitRef }: Props & {
  host: React.RefObject<HTMLDivElement | null>; collector: FramePerformanceCollector;
  orbitRef: React.MutableRefObject<((x: number, y: number) => void) | null>;
}) {
  const { size, gl, get } = useThree();
  const mesh = useRef<InstancedMesh>(null);
  const controller = useRef(new InterruptibleCameraTransition());
  const initialized = useRef(false);
  const lastScreen = useRef(0);
  const pointer = useRef<{ x: number; y: number; instanceId: number } | null>(null);
  const focus = frame.view.focusNodeId;
  useLayoutEffect(() => {
    const goal = fitContext(frame.layout, size.width, size.height, focus);
    diagnostics.goal = goal;
    controller.current.moveTo(goal, performance.now(), reducedMotion || !initialized.current);
    initialized.current = true;
  }, [frame.layout, size.width, size.height, focus, reducedMotion]);
  useEffect(()=>{
    legacyCamera=()=>controller.current.focus(frame.layout.positions["node-sea-career"]!,performance.now(),24);
    return ()=>{legacyCamera=null;};
  },[frame.layout]);
  useEffect(() => {
    const releaseScene = own("scene"), releaseFrame = own("frameSubscription");
    diagnostics.gpu = () => ({ ...gl.info.memory, subscribers: get().internal.subscribers.length });
    orbitRef.current = (x, y) => controller.current.setImmediate(orbitCamera(controller.current.current, x, y));
    return () => { releaseFrame(); releaseScene(); orbitRef.current = null; diagnostics.evidence = null; };
  }, [get, gl, orbitRef]);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const matrix = new Matrix4();
    frame.graph.nodes.forEach((node, index) => {
      const point = frame.layout.positions[node.id], radius = radiusFor(node.id, focus);
      if (!point) return;
      matrix.makeScale(radius, radius, radius).setPosition(point.x, point.y, point.z);
      mesh.current!.setMatrixAt(index, matrix);
      mesh.current!.setColorAt(index, new Color(node.id === focus ? "#ffffff" : contextIds(focus).includes(node.id) ? "#8ee8c7" : "#38615e"));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [frame, focus]);
  const lines = useMemo(() => {
    const normal: number[] = [], bridge: number[] = [];
    for (const edge of frame.graph.edges) {
      const a = frame.layout.positions[edge.sourceId], b = frame.layout.positions[edge.targetId];
      if (a && b) (frame.graph.bridges.some((item) => item.edgeId === edge.id) ? bridge : normal).push(a.x,a.y,a.z,b.x,b.y,b.z);
    }
    return [new Float32Array(normal), new Float32Array(bridge)];
  }, [frame.graph, frame.layout]);
  useFrame(({ camera }, delta) => {
    const now = performance.now(), current = controller.current.step(now);
    camera.position.set(current.position.x,current.position.y,current.position.z);
    camera.up.set(current.up.x,current.up.y,current.up.z);
    camera.lookAt(current.target.x,current.target.y,current.target.z);
    camera.updateMatrixWorld();
    onCameraChange(current);
    collector.record(delta,gl.info.render.calls);
    if (diagnostics.recording && diagnostics.trace.length < 6000 && host.current) diagnostics.trace.push({time:now,camera:current,moving:controller.current.moving,focus,viewport:measureViewport(host.current)});
    const layer = host.current?.querySelector<HTMLDivElement>(".m1-label-layer");
    if (!layer || !(camera instanceof PerspectiveCamera)) return;
    const ids = contextIds(focus);
    layer.querySelectorAll<HTMLElement>("[data-node-id]").forEach((element) => {
      const id = element.dataset.nodeId!, p = frame.layout.positions[id];
      if (!p) {element.style.display="none";return;}
      const screen = projection(p,radiusFor(id,focus),camera,size.width,size.height), index = ids.indexOf(id);
      element.style.display = index < 0 || !screen.inFrustum ? "none" : "block";
      element.style.left = `${screen.x-LABEL_WIDTH/2}px`;
      // Fixed alternating lanes, not an automatic visibility/search engine.
      element.style.top = `${screen.y + (index === 1 ? screen.radiusPx+10 : -screen.radiusPx-LABEL_HEIGHT-(id === "node-you" ? 60 : 10))}px`;
    });
    if (now-lastScreen.current < 80 || !mesh.current) return;
    lastScreen.current = now;
    const box = host.current!.getBoundingClientRect(), labels = new Map<string,Rect>();
    layer.querySelectorAll<HTMLElement>("[data-node-id]").forEach((element) => {
      if (element.style.display === "none") return;
      const rect = element.getBoundingClientRect();
      labels.set(element.dataset.nodeId!,{x:rect.x-box.x,y:rect.y-box.y,width:rect.width,height:rect.height});
    });
    const evidence = inspectScreen({...frame,view:{...frame.view,camera:current}},camera,mesh.current,size.width,size.height,labels,controller.current.moving,measureViewport(host.current!));
    diagnostics.evidence = evidence;
    if (diagnostics.recording && diagnostics.screens.length < 1000) diagnostics.screens.push(evidence);
  });
  function down(event: ThreeEvent<PointerEvent>) {
    if (event.instanceId !== undefined) pointer.current = {x:event.clientX,y:event.clientY,instanceId:event.instanceId};
  }
  function up(event: ThreeEvent<PointerEvent>) {
    const start = pointer.current; pointer.current = null;
    const node = start ? frame.graph.nodes[start.instanceId] : undefined;
    if (start && node && isPickGesture(start,{x:event.clientX,y:event.clientY})) onPick(node.id);
  }
  return <>
    <ambientLight intensity={1.2} />
    <directionalLight position={[22,30,38]} intensity={1.7} />
    {lines.map((array,index) => <lineSegments key={index}>
      <bufferGeometry ref={observe}><bufferAttribute attach="attributes-position" args={[array,3]} /></bufferGeometry>
      <lineBasicMaterial ref={observe} color={index ? "#ffd497" : "#4e817b"} transparent opacity={index ? 1 : 0.09} />
    </lineSegments>)}
    <instancedMesh ref={(value) => {mesh.current=value;observe(value);}} args={[undefined,undefined,frame.graph.nodes.length]} onPointerDown={down} onPointerUp={up}>
      <sphereGeometry ref={observe} args={[1,12,8]} />
      <meshStandardMaterial ref={observe} roughness={0.72} metalness={0.12} />
    </instancedMesh>
  </>;
}

export const GraphScene = forwardRef<SpikeSceneHandle, Props>(function GraphScene(props,ref) {
  const host = useRef<HTMLDivElement>(null), orbitRef = useRef<((x:number,y:number)=>void) | null>(null);
  const drag = useRef<{x:number;y:number} | null>(null);
  const collector = useMemo(() => new FramePerformanceCollector(),[]);
  useImperativeHandle(ref,()=>({
    beginMeasurement() { collector.begin(); },
    endMeasurement(simulatedNodes) {return collector.end({visibleNodes:props.frame.graph.nodes.length,visibleEdges:props.frame.graph.edges.length,labels:contextIds(props.frame.view.focusNodeId).length,simulatedNodes});},
  }),[collector,props.frame]);
  return <div ref={host} className="m1-scene-host" data-testid="m1-scene"
    onPointerDownCapture={(event)=>{drag.current={x:event.clientX,y:event.clientY};}}
    onPointerMoveCapture={(event)=>{const last=drag.current;if(last && event.buttons && !isPickGesture(last,{x:event.clientX,y:event.clientY})) {orbitRef.current?.(event.clientX-last.x,event.clientY-last.y);drag.current={x:event.clientX,y:event.clientY};}}}
    onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
    <Canvas camera={{position:[0,0,90],fov:46,near:0.1,far:500}} dpr={[1,1.5]} gl={{antialias:true,powerPreference:"high-performance"}} fallback={<p role="alert">此设备无法建立三维场景。</p>}>
      <color attach="background" args={["#071014"]} />
      <SceneContent {...props} host={host} collector={collector} orbitRef={orbitRef} />
    </Canvas>
    <div className="m1-label-layer" aria-hidden="true">{PATH_IDS.map((id)=>{
      const node=props.frame.graph.nodes.find((n)=>n.id===id);
      return <span key={id} data-node-id={id}>{node ? displayNodeName(node) : "加载中"}</span>;
    })}</div>
  </div>;
});
