// Host-side restrictions only. The sandbox never receives conversations or images.
export default {
  id:'sticker-learning', name:'表情学习规则', version:'1.0.0', api:1, module:'daily',
  capabilities:[], hostAccess:['policy'],
  settings:[
    {key:'groupsOnly',type:'boolean',label:'禁止 AI 收藏私聊表情',default:false},
    {key:'messageOnly',type:'boolean',label:'仅允许收藏当前会话消息中的图片，禁止外链',default:false},
    {key:'requireRemark',type:'boolean',label:'AI 收藏表情时必须填写备注',default:false},
  ],
};
