import {expect,it} from 'vitest';
import {sha256} from '@/modules/graph-core/m3/json';
import {emptyLibrary,exportBackup,importDocument,MAX_GRAPH_BYTES,MAX_IMPORT_BYTES,validateGraph} from './model';

it('round trips a valid near-capacity graph including the backup envelope',async()=>{
  const library=emptyLibrary(),body='合成备份验证 📝\n'.repeat(1000),now='2026-09-29T00:00:00.000Z';
  library.graph.episodes.push({id:'synthetic-episode',sourceType:'manual',sourceRef:'manual://capacity-test',rawContent:body,contentHash:await sha256(body),occurredAt:now,recordedAt:now,metadata:{padding:''}});
  const bytes=(s:string)=>new TextEncoder().encode(s).length;
  library.graph.episodes[0]!.metadata.padding='x'.repeat(MAX_GRAPH_BYTES-bytes(JSON.stringify(library.graph)));
  expect(bytes(JSON.stringify(library.graph))).toBe(MAX_GRAPH_BYTES);
  await expect(validateGraph(library.graph)).resolves.toEqual(library.graph);
  const backup=await exportBackup(library);
  expect(bytes(backup)).toBeGreaterThan(MAX_GRAPH_BYTES);expect(bytes(backup)).toBeLessThan(MAX_IMPORT_BYTES);
  const restored=await importDocument(backup,'capacity.json');expect(restored.graph).toEqual(library.graph);
  library.graph.episodes[0]!.metadata.padding+='x';
  await expect(exportBackup(library)).rejects.toThrow('20MB');
},30000);
it('rejects over-budget input before decoding JSON',async()=>{
  await expect(importDocument(' '.repeat(MAX_IMPORT_BYTES+1),'oversized.json')).rejects.toThrow('64MiB');
});
