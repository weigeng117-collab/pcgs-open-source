"use client";
import {useEffect,useMemo,useRef,useSyncExternalStore} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import {createLightClock,startAmbientTicker} from './light-clock';
const preference='(prefers-reduced-motion: reduce)';
function subscribe(notify:()=>void){const media=window.matchMedia(preference);media.addEventListener('change',notify);return()=>media.removeEventListener('change',notify);}
export function useReducedLightMotion(){return useSyncExternalStore(subscribe,()=>window.matchMedia(preference).matches,()=>true);}
/** Idle decoration uses a bounded cadence; focus and input retain display cadence. */
export function useLightMotion(enabled:boolean,focused=false){
 const invalidate=useThree(s=>s.invalidate);
 const clock=useMemo(()=>createLightClock(),[]);
 const active=useRef(false);
 useEffect(()=>{
  let stopTicker=()=>{};
  const resume=()=>{stopTicker();active.current=enabled&&!document.hidden;clock.setMotion(active.current);invalidate();stopTicker=active.current&&!focused?startAmbientTicker(invalidate):()=>{};};
  document.addEventListener('visibilitychange',resume);resume();
  return()=>{active.current=false;stopTicker();document.removeEventListener('visibilitychange',resume);};
 },[clock,enabled,focused,invalidate]);
 useFrame((_,delta)=>{if(active.current){clock.advance(delta);if(focused)invalidate();}});
 return clock.uniforms;
}
