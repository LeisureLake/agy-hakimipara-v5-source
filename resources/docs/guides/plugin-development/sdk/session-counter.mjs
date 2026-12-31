// Optional first-party sample. Copy this single file into extensions/.
export default {
  id: 'session-counter',
  name: '会话计数器',
  version: '1.1.0',
  module: 'daily',
  description: '只记录当前会话的计数。可选每日给主人发送一条提醒。',
  hostAccess: ['storage'],
  capabilities: [],
  settings: [
    {key:'remind',type:'boolean',label:'每天本地时间 09:00 提醒主人（需另开定时白名单）',default:false},
  ],
  menuCommands: [
    {command:'/计数',description:'为当前会话加一'},
    {command:'/查数',description:'查看当前会话的计数'},
  ],
  commands: {
    '/计数':()=>({handled:true,hostRequest:{kind:'increment',key:'count',previousKey:'total'}}),
    '/查数':()=>({handled:true,hostRequest:{kind:'get',key:'count',previousKey:'total'}}),
  },
  hooks: {
    onTick:({config,nowMs})=>{
      const at=new Date(nowMs);
      return config.remind===true && at.getHours()===9 && at.getMinutes()===0
        ? {deliveries:[{target:'owner_private',text:'今天可以用 /计数 记录一次进度。'}]}
        : {deliveries:[]};
    },
  },
};
