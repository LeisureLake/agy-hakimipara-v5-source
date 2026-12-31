export default {
  id:'music-policy',
  name:'点歌 · 来源与分享偏好',
  version:'1.0.0',
  api:1,
  module:'daily',
  capabilities:[],
  hostAccess:['policy'],
  settings:[
    {key:'source',type:'select',label:'双源搜索同分优先',default:'auto',options:[
      {value:'auto',label:'保持宿主排序'},
      {value:'netease',label:'网易云音乐'},
      {value:'qq',label:'QQ 音乐'},
    ]},
    {key:'linkOnly',type:'boolean',label:'自动分享一律使用链接，避免卡片不兼容',default:false},
  ],
  actions:{
    preferences:{label:'读取偏好',hidden:true,run:({config})=>({
      source:config.source??'auto',linkOnly:config.linkOnly===true,
    })},
  },
};
