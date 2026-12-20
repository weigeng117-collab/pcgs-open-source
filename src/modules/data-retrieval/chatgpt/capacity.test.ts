import {it,expect} from 'vitest';
import {performance} from 'node:perf_hooks';
import {mkdirSync,writeFileSync} from 'node:fs';
import {importDocument,mergeChatGPTGraphs,emptyGraph,MAX_GRAPH_BYTES,MAX_IMPORT_BYTES} from '../local/model';
import {ChatGPTImportError} from './import';
function syntheticExport(count:number,characters:number){
 const mapping:Record<string,unknown>={root:{id:'root',parent:null,children:['node-0'],message:null}};
 for(let i=0;i<count;i++)mapping[`node-${i}`]={id:`node-${i}`,parent:i?`node-${i-1}`:'root',children:i+1<count?[`node-${i+1}`]:[],message:{id:`message-${i}`,create_time:1700000000+i,author:{role:['user','assistant','system','tool'][i%4]},content:{parts:[`合成压力数据 ${i}：`+'x'.repeat(characters)]}}};
 return JSON.stringify([{id:'synthetic-capacity-conversation',title:'合成容量测试（不是用户历史）',current_node:`node-${count-1}`,mapping}]);
}
it('imports a bounded 1000-message source without truncation, deduplicates it, and rejects graph overflow atomically',async()=>{
 const input=syntheticExport(1000,7000),start=performance.now(),result=await importDocument(input,'conversations.json');
 const graphBytes=Buffer.byteLength(JSON.stringify(result.graph));expect(graphBytes).toBeGreaterThan(14*1024*1024);expect(graphBytes).toBeLessThan(MAX_GRAPH_BYTES);expect(result.graph.episodes).toHaveLength(1000);expect(result.graph.evidence).toHaveLength(1000);expect(result.report).toMatchObject({messages:1000,textMessages:1000,failures:[],roles:{user:250,assistant:250,system:250,tool:250}});
 const merged=await mergeChatGPTGraphs(await mergeChatGPTGraphs(emptyGraph(),result.graph),result.graph);expect(merged.episodes).toHaveLength(1000);expect(merged.evidence).toHaveLength(1000);expect(merged.nodes).toHaveLength(1);
 const overflow=syntheticExport(1000,11000);expect(Buffer.byteLength(overflow)).toBeLessThan(MAX_IMPORT_BYTES);let failed=false;
 try{await importDocument(overflow,'conversations.json');}catch(e){expect(e).toBeInstanceOf(ChatGPTImportError);expect((e as ChatGPTImportError).report.textMessages).toBe(1000);expect((e as ChatGPTImportError).report.failures).toContainEqual({conversationIndex:0,code:'graph-capacity-or-validation'});failed=true;}expect(failed).toBe(true);expect(merged.episodes).toHaveLength(1000);
 mkdirSync('.artifacts/navigation-20261001',{recursive:true});writeFileSync('.artifacts/navigation-20261001/import-capacity.json',JSON.stringify({synthetic:true,messages:1000,roles:result.report!.roles,inputBytes:Buffer.byteLength(input),graphBytes,graphLimitBytes:MAX_GRAPH_BYTES,overflowInputBytes:Buffer.byteLength(overflow),overflowRejected:true,repeatedImportMessages:merged.episodes.length,durationMs:Math.round(performance.now()-start),realData:false},null,2));
},30000);
