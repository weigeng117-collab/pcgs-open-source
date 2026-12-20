import type {KeyboardEvent} from 'react';

/** Dismiss a settings disclosure without forwarding Escape to scene navigation. */
export function dismissSettings(event:KeyboardEvent<HTMLDetailsElement>){
  if(event.key!=='Escape'||event.nativeEvent.isComposing||!event.currentTarget.open)return;
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.open=false;
  event.currentTarget.querySelector<HTMLElement>(':scope > summary')?.focus({preventScroll:true});
}
