import {expect,it} from "vitest";
import {freeArea,key} from "./model";
it("effective region excludes a real panel rather than using full canvas",()=>{const safe={x:24,y:24,width:364,height:500},panel={x:212,y:24,width:176,height:200};const r=freeArea(safe,[panel]);expect(r).toEqual({x:24,y:224,width:364,height:300});});
it("typed raw IDs remain different keys",()=>{expect(key({kind:"node",id:"a"})).not.toBe(key({kind:"supernode",id:"a"}));});
