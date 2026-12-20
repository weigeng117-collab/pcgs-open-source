/** Own gestures only over the 3D scene. Reading panels retain native scrolling. */
export function bindSpaceGestures(host:HTMLElement,zoom:(delta:number,mode:number)=>void){
 const tool=(target:EventTarget|null)=>target instanceof Element&&!target.closest('[data-atlas-node]')&&Boolean(target.closest('button,input,select,textarea,label,[contenteditable="true"],[data-atlas-tools]'));
 let gesture=false,scale=1;
 const wheel=(event:WheelEvent)=>{if(tool(event.target))return;event.preventDefault();if(!gesture)zoom(event.deltaY*(event.ctrlKey?2:1),event.deltaMode);};
 const start=(event:Event)=>{if(tool(event.target))return;event.preventDefault();gesture=true;scale=(event as Event&{scale?:number}).scale||1;};
 const change=(event:Event)=>{if(!gesture)return;event.preventDefault();const next=(event as Event&{scale?:number}).scale;if(next&&Number.isFinite(next)&&next>0){zoom(-Math.log(next/scale)*180,0);scale=next;}};
 const end=(event:Event)=>{if(gesture)event.preventDefault();gesture=false;scale=1;};
 const blur=()=>{gesture=false;scale=1;};
 host.addEventListener('wheel',wheel,{passive:false});host.addEventListener('gesturestart',start,{passive:false});host.addEventListener('gesturechange',change,{passive:false});host.addEventListener('gestureend',end,{passive:false});window.addEventListener('blur',blur);
 return()=>{host.removeEventListener('wheel',wheel);host.removeEventListener('gesturestart',start);host.removeEventListener('gesturechange',change);host.removeEventListener('gestureend',end);window.removeEventListener('blur',blur);};
}
