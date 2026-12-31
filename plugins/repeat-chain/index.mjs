// Declarative policy. Group messages and sender identities never enter the sandbox.
export default {
  id:'repeat-chain', name:'群聊复读规则', version:'1.0.0', api:1, module:'daily',
  capabilities:[], hostAccess:['policy'],
  settings:[
    {key:'textOnly',type:'boolean',label:'仅跟读纯文字，不跟读 QQ 表情',default:false},
    {key:'threePeople',type:'boolean',label:'至少三人参与（保留更高的原门槛）',default:false},
  ],
};
