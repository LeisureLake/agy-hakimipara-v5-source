import { AsyncLocalStorage } from 'node:async_hooks';
import { parseV2FastEnvelope } from './fast-envelope.js';

export type Control = {
  mode: 'tags'|'quiet'|'tools';
  key: string;
  actions?:string[];
  current(): boolean;
};
type Scope = { control:Control; sessionId:string; signal:AbortSignal|null; consumed:boolean };
const jobs = new AsyncLocalStorage<Scope | undefined>();
const events = new WeakMap<object,Scope>();
const running = new WeakMap<object,Map<string,Scope>>();

// Only a local function can create a control. Never infer authority from prompt text or preview.
export type ControlFactory = () => Control;
export function runControl(sessionId:string, job:{consoleControl?:ControlFactory;recallSignal:AbortSignal|null},
  run:()=>Promise<void>) {
  const control=job.consoleControl?.();
  if(!control)return jobs.run(undefined,run);
  const scope={sessionId,control,signal:job.recallSignal,consumed:false};
  const table=controlTable(control);
  if(!control.current()||scope.signal?.aborted)return Promise.resolve();
  table?.set(control.key,scope);
  return jobs.run(scope,async()=>run()).finally(()=>{
    if(table?.get(control.key)===scope)table.delete(control.key);
  });
}
const owners=new WeakMap<Control,object>();
function controlTable(control:Control){
  const owner=owners.get(control);
  if(!owner)return;
  let table=running.get(owner);
  if(!table)running.set(owner,table=new Map());
  return table;
}
export function bindControl(owner:object,control:Control):ControlFactory{
  owners.set(control,owner);
  return ()=>control;
}
export function consolePolicy<T>(owner:object,key:string,lease:T){
  const scope=running.get(owner)?.get(key);
  if(!scope)return lease;
  const {control}=scope;
  const live=!scope.signal?.aborted && !scope.consumed && control.current();
  if(live && control.mode==='tools')return lease;
  return {enforceTextReadOnly:true,enforceActionGate:true,allowedCategories:live && control.mode==='tags' ? control.actions ?? [] : []};
}
export function markControlEvent(sessionId:string,event:object){
  const scope=jobs.getStore();
  if(scope?.sessionId===sessionId)events.set(event,scope);
}
export function controlEvent(event:object){return events.get(event);}
export function takeReply(scope:Scope,key:string,text:string){
  if(scope.consumed)return;
  scope.consumed=true;
  if(scope.control.mode!=='tags'||scope.signal?.aborted||scope.control.key!==key||!scope.control.current())return;
  const parsed=parseV2FastEnvelope(text);
  if(parsed?.kind==='reply')return parsed.messages.join('\n');
}
