/** Private renderer clock. Neither phase nor radiance is graph state. */
export function createLightClock(){
 const uniforms={lightTime:{value:0},lightMotion:{value:0},ambientMotion:{value:0}};
 return {
  uniforms,
  setMotion:(active:boolean)=>{if(active){uniforms.lightMotion.value=1;uniforms.ambientMotion.value=1;}},
  advance:(elapsed:number)=>{if(Number.isFinite(elapsed))uniforms.lightTime.value+=Math.min(.1,Math.max(0,elapsed));},
 };
}
export type LightUniforms=ReturnType<typeof createLightClock>['uniforms'];
/** Decoration idles at 24 Hz. Camera input continues to invalidate independently. */
export function startAmbientTicker(invalidate:()=>void){
 const timer=setInterval(invalidate,1000/24);
 return ()=>clearInterval(timer);
}
