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
export type Result = {handled?:boolean; reply?:string};
type Callback<T,R>=(ctx:T)=>R|Promise<R>;
export interface Plugin {
  id:string; name:string; description:string; version:string;
  module:'daily'|'behavior'|'ops'|'channels';
  capabilities: ('network'|'filesystem'|'process'|'dynamic-code'|'plugin-config'|'onebot'|'external-mcp')[];
  settings?:Array<{key:string;label:string;type:'text'|'number'|'boolean'|'password'|'textarea'|'select';default?:string|number|boolean}>;
  menuCommands?:Array<{command:string;description:string}>;
  commands?:Record<string,Callback<CommandContext,Result>>;
  hooks?:{
    onMessage?:Callback<Message,{block?:boolean; reply?:string}>;
    onBeforeWake?:Callback<Wake,{skip?:boolean;extraPrompt?:string}>;
    onTick?:Callback<Tick,{deliveries:Array<{target:'owner_private';text:string}>}>;
  };
}
