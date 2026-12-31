/** API 1 · sandbox callback subset. Optional fields depend on the event source. */
export interface Context {
  config: Readonly<Record<string,string|number|boolean>>;
  sessionKey?: string;
  signal?: AbortSignal;
}
export interface CommandContext extends Context {
  command:string;
  rawText:string;
  args:string;
}
export interface Message extends Context { text:string }
export interface Wake extends Context { recentUserText?:string; isOwnerSession?:boolean }
export interface Tick { nowMs:number; minuteKey:string; config:Context['config']; signal?:AbortSignal }
/** policy only applies to host-defined integrations. Installation never grants access. */
export type HostAccess = 'storage'|'model'|'media'|'policy';
/** previousKey reads a legacy key within the same plugin and session. It never removes the legacy value. */
export type HostRequest =
  | {kind:'get'|'increment'|'remove';key:string;previousKey?:string}
  | {kind:'set';key:string;value:string}
  | {kind:'model';prompt:string}
  | {kind:'image';base64:string}
  | {kind:'face';id:number};
export type Result = {handled?:boolean; reply?:string} | {handled:true;hostRequest:HostRequest};
type Callback<T,R>=(ctx:T)=>R|Promise<R>;
export interface Plugin {
  id:string; name:string; description:string; version:string;
  module:'daily'|'behavior'|'ops'|'channels';
  capabilities: ('network'|'filesystem'|'process'|'dynamic-code'|'plugin-config'|'onebot'|'external-mcp')[];
  hostAccess?: HostAccess[];
  settings?:Array<{key:string;label:string;type:'text'|'number'|'boolean'|'password'|'textarea'|'select';default?:string|number|boolean}>;
  menuCommands?:Array<{command:string;description:string}>;
  commands?:Record<string,Callback<CommandContext,Result>>;
  actions?:Record<string,{label:string;run:Callback<{config:Record<string,unknown>;payload:Record<string,unknown>},unknown>}>;
  hooks?:{
    onMessage?:Callback<Message,{block?:boolean; reply?:string}>;
    onBeforeWake?:Callback<Wake,{skip?:boolean;extraPrompt?:string}>;
    onTick?:Callback<Tick,{deliveries:Array<{target:'owner_private';text:string}>}>;
  };
}
