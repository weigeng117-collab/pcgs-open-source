import { SAFETY } from "@/modules/interaction/spike/context-fit";

export type Rect = { x: number; y: number; width: number; height: number };
export type ViewportEvidence = {
  host: Rect; layout: Rect; visual: Rect; intersection: Rect; safe: Rect;
  occluders: Rect[]; scrollX: number; scrollY: number; controlsScrollTop: number;
};
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x+b.width && a.x+a.width > b.x && a.y < b.y+b.height && a.y+a.height > b.y;
}
export function intersection(...rects: Rect[]): Rect {
  const x = Math.max(...rects.map(r=>r.x)), y = Math.max(...rects.map(r=>r.y));
  return {x,y,width:Math.max(0,Math.min(...rects.map(r=>r.x+r.width))-x),height:Math.max(0,Math.min(...rects.map(r=>r.y+r.height))-y)};
}
export function inset(rect: Rect, padding=SAFETY): Rect {
  return {x:rect.x+padding,y:rect.y+padding,width:Math.max(0,rect.width-padding*2),height:Math.max(0,rect.height-padding*2)};
}
export function contained(rect: Rect, area: Rect): boolean {
  return area.width>0 && area.height>0 && rect.x>=area.x && rect.y>=area.y && rect.x+rect.width<=area.x+area.width && rect.y+rect.height<=area.y+area.height;
}
export function clearOfUi(rect: Rect, viewport: ViewportEvidence): boolean {
  return viewport.occluders.every(other=>!overlaps(rect,other));
}
function domRect(element: Element): Rect {
  const {x,y,width,height}=element.getBoundingClientRect();return {x,y,width,height};
}
export function measureViewport(hostElement: HTMLElement): ViewportEvidence {
  const host=domRect(hostElement);
  const layout={x:0,y:0,width:document.documentElement.clientWidth,height:window.innerHeight};
  const view=window.visualViewport;
  const visual=view?{x:view.offsetLeft,y:view.offsetTop,width:view.width,height:view.height}:layout;
  const available=intersection(host,layout,visual);
  const occluders=Array.from(document.querySelectorAll<HTMLElement>("[data-m1-occluder]"))
    .filter(element=>{const style=getComputedStyle(element);return style.display!=="none" && style.visibility!=="hidden" && Number(style.opacity)>0;})
    .map(domRect).filter(rect=>overlaps(rect,available));
  return {host,layout,visual,intersection:available,safe:inset(available),occluders,scrollX:window.scrollX,scrollY:window.scrollY,controlsScrollTop:document.querySelector("[data-m1-controls]")?.scrollTop ?? 0};
}
