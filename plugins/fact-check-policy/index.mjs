function decide({payload,config}) {
  // Only carrier flags reach this action. The host owns every actual fact check.
  const quiet=payload.forward===true
    ? config.includeForward===true
    : payload.media===true && payload.long===true && payload.share===true;
  return {action:quiet?'normal-chat':'native'};
}

export default {
  id:'fact-check-policy',
  name:'基米求真 · 自动降噪',
  version:'1.0.0',
  api:1,
  module:'daily',
  capabilities:[],
  hostAccess:['policy'],
  settings:[
    {key:'includeForward',type:'boolean',label:'也对未命中风险词的合并转发降噪',default:false},
  ],
  actions:{decide:{label:'判断是否保留普通聊天',hidden:true,run:decide}},
};
