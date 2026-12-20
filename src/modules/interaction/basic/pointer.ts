export function isSelectionGesture(start: {x:number;y:number;id:string}, end: {x:number;y:number;id:string}): boolean {
  return start.id === end.id && Math.hypot(end.x-start.x,end.y-start.y) <= 6;
}
