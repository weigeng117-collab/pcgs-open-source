export type Rect = {x:number;y:number;width:number;height:number};
export function overlaps(a:Rect,b:Rect) { return a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y; }
export function contains(a:Rect,b:Rect) {return b.width>0&&b.height>0&&a.x>=b.x&&a.y>=b.y&&a.x+a.width<=b.x+b.width&&a.y+a.height<=b.y+b.height;}
export function measureArea(host:HTMLElement, occluders:readonly HTMLElement[]) {
  const r=host.getBoundingClientRect(), v=window.visualViewport;
  const x=Math.max(r.x,0,v?.offsetLeft??0),y=Math.max(r.y,0,v?.offsetTop??0);
  const right=Math.min(r.right,document.documentElement.clientWidth,(v?.offsetLeft??0)+(v?.width??innerWidth));
  const bottom=Math.min(r.bottom,innerHeight,(v?.offsetTop??0)+(v?.height??innerHeight));
  return {host:{x:r.x,y:r.y,width:r.width,height:r.height},safe:{x:x+24,y:y+24,width:Math.max(0,right-x-48),height:Math.max(0,bottom-y-48)},scrollY,occluders:occluders.filter(e=>{const s=getComputedStyle(e);return s.display!=="none"&&s.visibility!=="hidden"&&Number(s.opacity)>0;}).map(e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};})};
}
