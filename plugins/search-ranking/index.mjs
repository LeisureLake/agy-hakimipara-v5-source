// Each site is a per-request integer. Never request the search query or URLs.
function rank({payload,config}){
  const rows=payload.rows;
  if(!Array.isArray(rows)||rows.length>8)throw Error('候选数量无效');
  const order=rows.map((_,i)=>i);
  if(config.preferSummary===true){
    order.sort((a,b)=>Number(rows[b].summary)-Number(rows[a].summary));
  }
  if(config.diverseSites===false)return {order};
  const used=new Set(),first=[],remaining=[];
  for(const i of order){
    const site=rows[i].site;
    (used.has(site)?remaining:first).push(i);
    used.add(site);
  }
  return {order:first.concat(remaining)};
}

export default {
  id:'search-ranking',
  name:'联网检索 · 来源排序',
  version:'1.0.0',
  api:1,
  module:'daily',
  capabilities:[],
  hostAccess:['policy'],
  settings:[
    {key:'diverseSites',type:'boolean',label:'不同站点优先（同站点其余结果后移）',default:true},
    {key:'preferSummary',type:'boolean',label:'优先选择附摘要的结果',default:false},
  ],
  actions:{rank:{label:'排序',hidden:true,run:rank}},
};
