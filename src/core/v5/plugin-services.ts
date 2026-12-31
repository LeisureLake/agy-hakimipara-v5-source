import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { sniffImage } from './image-plan.js';
import { parsePlatformKey } from '../platform-key.js';
import { inOrder, publishAtomicText } from './atomic-json-writer.js';
type Plugin = { id:string;version:string;fileName:string;filePath?:string|undefined;
  loadFailed:boolean;hostAccess?:string[]|undefined;lastError:string };

const rights = ['storage', 'model', 'media'];
const deny = '插件未获授权或当前会话不可用';
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
type Row = Record<string, unknown>;
export type PluginModel = (id: string, prompt: string, signal: AbortSignal) => Promise<string>;
export function requestedAccess(raw: unknown, fallback?:unknown) {
  if(raw===undefined)raw=fallback;
  return Array.isArray(raw) ? rights.filter(key => raw.includes(key)) : [];
}
function record(data: unknown): data is Row {
  return !!data && typeof data === 'object' && !Array.isArray(data);
}
async function read(file: string): Promise<Row> {
  try {
    const data: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!record(data)) throw Error('invalid plugin state');
    return data;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw err;
  }
}
function validKey(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z][\w.-]{0,47}$/.test(value) && !Object.hasOwn(Object.prototype,value);
}
function updateValue(data:Row,key:string,req:Row) {
  if (req.kind === 'increment') {
    const next = Number(data[key] ?? 0) + 1;
    if (!Number.isSafeInteger(next)) throw Error('invalid counter');
    data[key] = next;
  } else if (req.kind === 'set' && typeof req.value === 'string' && req.value.length <= 1000) data[key] = req.value;
  else if (req.kind === 'remove') delete data[key];
  else throw Error('invalid storage operation');
}
async function storage(file: string, req: Row, current: () => boolean) {
  return inOrder(file, async () => {
    const data = await read(file);
    const key = req.key;
    if (!validKey(key) || !current()) throw Error('invalid key');
    // Renames are additive so an older version can still read its original keys.
    if (!Object.hasOwn(data,key) && validKey(req.previousKey) && Object.hasOwn(data,req.previousKey))
      data[key] = data[req.previousKey];
    if (req.kind === 'get') return String(data[key] ?? '暂无记录');
    updateValue(data,key,req);
    const text = JSON.stringify(data);
    if (Object.keys(data).length > 64 || Buffer.byteLength(text) > 16384) throw Error('storage quota');
    await publishAtomicText(file,text,current);
    return String(data[key] ?? '已删除');
  });
}

type Entry = { fingerprint: string; granted: string[]; generation: AbortController; plugin: Plugin };
export function createPluginServices(stateDir: string, active: (plugin: Plugin) => boolean) {
  const entries = new Map<string,Entry>();
  const busy = new Set<string>();
  const cooldown = new Map<string,number>();
  let model: PluginModel | undefined;
  const folder = (id:string) => path.join(stateDir,'plugin-services',hash(id));
  const permissionFile = (id:string) => path.join(folder(id),'access.json');
  function invalidate(id:string) {
    const entry = entries.get(id);
    if (!entry) return;
    entry.generation.abort();
    entry.generation = new AbortController();
  }
  function forget(id:string) {
    invalidate(id);
    entries.delete(id);
    cooldown.delete(id);
  }
  async function refresh(registry: ReadonlyMap<string,Plugin>) {
    for (const [id,entry] of entries) {
      if (registry.get(id) === entry.plugin) continue;
      forget(id);
      if (!registry.has(id)) await revokeRemoved(id);
    }
    for (const plugin of registry.values()) {
      const {id,filePath} = plugin;
      if (!stateDir || !filePath || plugin.loadFailed || !plugin.hostAccess?.length || entries.has(id)) continue;
      try {
        const fingerprint = hash(JSON.stringify([id,plugin.version,plugin.fileName,plugin.hostAccess,hash(await fs.readFile(filePath))]));
        const stored = await inOrder(permissionFile(id),()=>read(permissionFile(id)));
        if (registry.get(id) !== plugin) continue;
        const granted = stored.fingerprint === fingerprint ? requestedAccess(stored.granted) : [];
        entries.set(id,{plugin,fingerprint,granted,generation:new AbortController()});
      } catch {
        // Bad state must not grant access or prevent unrelated extensions from loading.
        plugin.lastError = '无法核验插件授权，请检查插件入口及授权文件';
      }
    }
  }
  async function revokeRemoved(id:string) {
    const file=permissionFile(id);
    await inOrder(file,()=>fs.rm(file,{force:true}));
  }
  async function setHostAccess(id:string, raw:unknown, expected?:string) {
    const entry = entries.get(id);
    const granted = requestedAccess(raw);
    if (!entry || !Array.isArray(raw) || raw.length !== granted.length ||
        (expected !== undefined && expected !== entry.fingerprint) ||
        granted.some(key=>!entry.plugin.hostAccess?.includes(key))) return {ok:false,error:'无效授权或插件版本已变化'};
    const file = permissionFile(id);
    try {
      return await inOrder(file,async()=>{
        const current = () => entries.get(id) === entry;
        if (!current()) throw Error('stale');
        invalidate(id);
        entry.granted = [];
        await publishAtomicText(file,JSON.stringify({fingerprint:entry.fingerprint,granted}),current);
        if (!current()) throw Error('stale');
        entry.granted = granted;
        return {ok:true};
      });
    } catch { return {ok:false,error:'授权保存失败，请重试'}; }
  }
  function describe(id:string) {
    const entry=entries.get(id);
    return entry ? {hostAccess:entry.plugin.hostAccess?.slice(),granted:entry.granted.slice(),fingerprint:entry.fingerprint} : {};
  }
  function image(value:unknown) {
    if(typeof value!=='string'||value.length>262144||!/^[a-zA-Z0-9+/]+={0,2}$/.test(value))return;
    const bytes=Buffer.from(value,'base64');
    if(bytes.toString('base64')!==value)return;
    const info=sniffImage(bytes);
    if(!info || !['png','jpeg'].includes(info.format) || info.animated ||
       info.width<1 || info.height<1 || info.width>2048 || info.height>2048)return;
    return 'base64://'+value;
  }
  async function generate(id:string,prompt:unknown,signal:AbortSignal) {
    if (!model || typeof prompt!=='string' || !prompt.trim() || prompt.length>1000)
      return '模型不可用或请求不符合限制';
    if (busy.has(id) || busy.size>=3 || (cooldown.get(id)??0)>Date.now()) return '模型请求过于频繁';
    busy.add(id);
    cooldown.set(id,Date.now()+10000);
    try {
      const bound=AbortSignal.any([signal,AbortSignal.timeout(12000)]);
      const result=await model(id,prompt,bound);
      bound.throwIfAborted();
      return result;
    } finally { busy.delete(id); }
  }
  function mediaReply(raw:Row,platform:string,current:()=>boolean) {
    if (platform==='wechat') return {reply:deny};
    if (raw.kind==='image') {
      const file=image(raw.base64);
      if (!file) return {reply:deny};
      return {reply:'',image:file,checkCurrentTarget:current};
    }
    if (typeof raw.id!=='number'||!Number.isInteger(raw.id)||raw.id<0||raw.id>399)
      return {reply:deny};
    return {reply:'',face:raw.id,checkCurrentTarget:current};
  }
  function capture() {
    return new Map([...entries].map(([id,e])=>[id,e.generation.signal]));
  }
  async function execute(id:string, raw:unknown, scope:unknown, snapshot:ReturnType<typeof capture>) {
    const entry=entries.get(id);
    const signal=snapshot.get(id);
    if (!record(raw)) return {reply:deny};
    const parsed=parsePlatformKey(scope);
    const kind=raw.kind;
    const right=kind==='model'?'model':(kind==='face'||kind==='image')?'media':'storage';
    const current=()=>!!entry && !!signal && !signal.aborted && active(entry.plugin) &&
      entry.granted.includes(right) && entries.get(id)===entry;
    if (!parsed || !current() || !signal) return {reply:deny};
    const session=(parsed.platform || 'qq')+':'+parsed.bareKey;
    try {
      if (right==='media') return mediaReply(raw,parsed.platform,current);
      const reply=kind==='model'
        ? await generate(id,raw.prompt,signal)
        : await storage(path.join(folder(id),hash(session)+'.json'),raw,current);
      return current()?{reply:reply.slice(0,1500),checkCurrentTarget:current}:{reply:''};
    } catch { return {reply:current()?'插件服务暂不可用':''}; }
  }
  function close(){ for(const id of entries.keys()) forget(id); }
  return {describe,refresh,invalidate,close,execute,capture,setHostAccess,bindModel(fn:PluginModel){model=fn;}};
}
