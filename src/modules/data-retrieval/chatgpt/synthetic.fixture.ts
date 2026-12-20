/** Invented data only. Never represents the user's history. */
export function syntheticConversation(){
 const message=(id:string,role:string,parts:unknown[])=>({id,author:{role},create_time:1700000000,content:{content_type:'text',parts}});
 return {id:'synthetic-conversation',title:'合成对话：学习与建议',current_node:'image',create_time:1700000000,update_time:1700000010,mapping:{
  root:{id:'root',parent:null as string|null,children:['system'],message:null},
  system:{id:'system',parent:'root',children:['user'],message:message('m-system','system',['合成系统说明，不是用户经历'])},
  user:{id:'user',parent:'system',children:['a1','a2'],message:message('m-user','user',['合成用户表达：我在学习。<img src=x onerror="window.importXSS=1">'])},
  a1:{id:'a1',parent:'user',children:[] as string[],message:message('m-a1','assistant',['合成助手建议：可以试试散步。这不是已发生的事实。'])},
  a2:{id:'a2',parent:'user',children:['tool'],message:message('m-a2','assistant',['合成替代分支：也可以先休息。'])},
  tool:{id:'tool',parent:'a2',children:['image'],message:message('m-tool','tool',['合成工具结果，不是用户经历'])},
  image:{id:'image',parent:'tool',children:[] as string[],message:message('m-image','user',['合成附件说明',{content_type:'image_asset_pointer',asset_pointer:'synthetic-only'}])},
 }};
}
