"use client";
import {useEffect,useMemo} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import {Vector2,type WebGLRenderer} from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
function setAutoReset(renderer:WebGLRenderer,value:boolean){renderer.info.autoReset=value;}
// Only radiance above the threshold blooms. UI remains crisp outside the canvas.
export function CelestialBloom(){
 const {gl,scene,camera,size,invalidate}=useThree();
 const pipeline=useMemo(()=>{
  const composer=new EffectComposer(gl),render=new RenderPass(scene,camera),bloom=new UnrealBloomPass(new Vector2(1,1),.65,.55,1.05),output=new OutputPass();
  composer.addPass(render);composer.addPass(bloom);composer.addPass(output);return {composer,render,bloom,output};
 },[gl,scene,camera]);
 useEffect(()=>{pipeline.composer.setPixelRatio(gl.getPixelRatio());pipeline.composer.setSize(size.width,size.height);invalidate();},[pipeline,gl,size,invalidate]);
 useEffect(()=>()=>{pipeline.render.dispose();pipeline.bloom.dispose();pipeline.output.dispose();pipeline.composer.dispose();},[pipeline]);
 // Preserve whole-frame draw-call accounting across the multiple composer passes.
 useEffect(()=>{const previous=gl.info.autoReset;setAutoReset(gl,false);return ()=>{setAutoReset(gl,previous);};},[gl]);
 useFrame((_,delta)=>{gl.info.reset();pipeline.composer.render(delta);},1);
 return null;
}
