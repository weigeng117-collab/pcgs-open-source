/** Allow layout two paints, but don't strand a transaction when a browser pauses RAF. */
export function afterPaintOrTimeout(task:()=>void,deadline=80){
 let frame=0,done=false;
 const cancel=()=>{done=true;cancelAnimationFrame(frame);clearTimeout(timer);};
 const finish=()=>{if(done)return;cancel();task();};
 const timer=setTimeout(finish,deadline);
 frame=requestAnimationFrame(()=>{if(!done)frame=requestAnimationFrame(finish);});
 return cancel;
}
