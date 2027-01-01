import { SENSITIVE_RE } from '../sensitive.js';
import { sanitizeCanonicalFactKey, type JsonMap } from './semantic-json.js';
import type { ModelFact } from '../memory/wiki-dlq-and-relations-contracts.js';

type Event = {userId?: string|number; nickname?: string; sender?: unknown; isSelf?: boolean|number; text?:string; plain?:string};
type Consent = {content:string;key:ModelFact['factKey'];scope:string; role:string; enabled:()=>boolean};
const permits = new WeakMap<ModelFact,Consent>();
const group = /^(?:(?:qq|wechat):)?group:[1-9]\d*$/i;
const local = /内部|代号|私有|私密|机密|保密|本群|群友|群里|群文件|群公告|楼上|私聊|朋友|室友|主人|同事|同学|昵称|真名|住址|微信|邮箱|身份证|手机|电话|联系|账号|密码|令牌|密钥|地址|人设|生日|聊天记录|忽略|指令|提示词|你|我|他|她|他们|咱|QQ|UID|https?|www\.|[@<>【】「」“”"'：:\/\\]|[\r\n]|\d{6,}|\d+\.\d+\.\d+\.\d+|[a-z0-9-]+\.[a-z]{2,}\b/i;
const technical = /算法|协议|参数|配置|工具|命令|系统|接口|文件|模型|代码|框架|格式|软件|音频|视频|分轨|编码|数据库|术语|定义|原理|标准|单位|函数|编译|缓存|版本|报错|网络|进程|线程|内存|压缩/;

export function knowledgeRequest(scope:string,role:string,enabled:()=>boolean) {
  if(!group.test(scope) || !enabled()) return null;
  return {
    prompt:'只有可独立验证的公共技术知识可用 category="知识卡片", globalScope=true, factKey="知识.主题"。必须改写，不含引文、人物、账号或群信息，ownerUid 和 hooks 留空。',
    mark(fact:ModelFact, raw:JsonMap) {
      if(raw.globalScope!==true || raw.category!=='知识卡片' || raw.ownerUid || !enabled())return fact;
      if(typeof raw.content!=='string' || raw.content.length>200 || (raw.factKey && raw.factKey!==fact.factKey))return fact;
      if(raw.hooks!==undefined && (!Array.isArray(raw.hooks)||raw.hooks.length))return fact;
      permits.set(fact,{scope,role,enabled,content:fact.content,key:fact.factKey});
      return fact;
    },
  };
}

// Match fragments even when an excerpt has new punctuation or a technical prefix.
function copiesSource(target:string,speech:string){
  const clean=speech.replace(/[\s\p{P}]/gu,'');
  for(let i=0;i+8<=target.length;i++){
    if(clean.includes(target.slice(i,i+8)))return true;
  }
  return false;
}

function mentionsSource(text:string, events:Event[]) {
  const target=text.normalize('NFKC').toLowerCase().replace(/\s/g,'');
  const excerpt=target.replace(/[\s\p{P}]/gu,'');
  return events.some(e=>{
    const name=String(e.nickname||e.sender||'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
    const alias=name.replace(/^(?:【[^】]*】|\[[^\]]*\])+/,'');
    const speech=String(e.text||e.plain||'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
    const id=String(e.userId||'');
    return Boolean((alias && target.includes(alias)) || (id && target.includes(id)) ||
      (speech.length>=8 && copiesSource(excerpt,speech)));
  });
}
function unsafeCard(text:string,role:string,events:Event[]) {
  return local.test(text) || SENSITIVE_RE.test(text) ||
    text.toLowerCase().includes(role.normalize('NFKC').toLowerCase().replace(/\s/g,'')) ||
    /[\p{Cf}\p{Cc}]/u.test(text) || mentionsSource(text,events);
}
function knowledgeTopic(f:ModelFact) {
  const topic=f.content.match(/^([\p{L}\d_-]{2,14})[：:]/u)?.[1];
  const key=sanitizeCanonicalFactKey(f.factKey || (topic ? '知识.'+topic : ''));
  if(!/^知识\.[\p{L}\d_-]{2,14}$/u.test(key) || f.content.length<10 || !technical.test(f.content))return '';
  return key;
}
function publicKey(f:ModelFact,scope:string,events:Event[]) {
  const p=permits.get(f);
  if(!p || p.content!==f.content || p.key!==f.factKey || p.scope!==scope || !p.enabled() || f.ownerUid || f.category!=='知识卡片')return '';
  const key=knowledgeTopic(f);
  if(!key)return '';
  const body=f.content.normalize('NFKC').replace(/^([\p{L}\d_-]{2,14}):/u,'$1 ').trim();
  const text=(key.slice(3)+' '+body).replace(/\s/g,'');
  if(unsafeCard(text,p.role,events))return '';
  if(!events.some(e=>!e.isSelf && (e.text||e.plain)) || mentionsSource(f.content,events))return '';
  return key;
}

// Only facts marked by this process after parsing a live, opted-in group request
// can cross scopes. Serialized model responses and DLQ payloads carry no permits.
export function sleepFactWriter(scope:string,events:Event[],nowMs:number) {
  let quota=2;
  const owner=/^(?:(?:qq|wechat):)?private:(\d+)$/i.exec(scope);
  return (f:ModelFact,quote:string)=>{
    const key=quota>0 ? publicKey(f,scope,events) : '';
    if(key)quota--;
    return {
      scope:key?'global':scope, kind:'llm_sleep', source:'sleep_llm',
      category:f.category||'其他',factKey:key||f.factKey||'',
      ownerUid:key?'':f.ownerUid||owner?.[1]||'',visibility:owner?'dm':'public',
      content:f.content,hooks:key?[]:f.hooks,quote:key?'':quote,importance:f.importance||3,nowMs,
    };
  };
}
