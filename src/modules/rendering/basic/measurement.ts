export class Measurement {
  private frames:number[]=[];
  private start:number|null=null;
  private calls=0;
  begin() {this.frames=[];this.start=performance.now();this.calls=0;}
  sample(delta:number,calls:number) {if(this.start!==null){this.frames.push(delta*1000);this.calls=Math.max(this.calls,calls);}}
  end() {if(this.start===null)throw new Error("尚未开始采样");const durationMs=performance.now()-this.start;this.start=null;const sorted=[...this.frames].sort((a,b)=>a-b);return {durationMs,fps:this.frames.length*1000/durationMs,frameTimeP50:sorted[Math.ceil((sorted.length-1)*.5)]??0,frameTimeP95:sorted[Math.ceil((sorted.length-1)*.95)]??0,drawCallsMax:this.calls};}
}
