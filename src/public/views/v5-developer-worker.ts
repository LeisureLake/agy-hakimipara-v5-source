type DeveloperFiles=Map<string,Uint8Array>;
type DeveloperInspection={tool:string;scope:string;files:number;blocked:boolean;findings:unknown[]};
declare function developerCheck(files:DeveloperFiles):DeveloperInspection;
declare function developerMarkdown(report:DeveloperInspection & {sha256:string}):string;
declare function developerDigest(bytes:Uint8Array):Promise<string>;
declare function developerUnpack(data:Uint8Array):Promise<DeveloperFiles>;
declare function developerDirectory(files:File[]):Promise<DeveloperFiles>;
declare function developerPack(files:DeveloperFiles):Uint8Array<ArrayBuffer>;
async function developerAudit(files:File[],dir:boolean){
  if(!files.length||files.length>500)throw Error('文件数超出范围');
  if(!dir && (files.length!==1||files[0]!.size>20*1024*1024))throw Error('压缩包超出范围');
  const archive=dir?null:new Uint8Array(await files[0]!.arrayBuffer());
  const content=archive?await developerUnpack(archive):await developerDirectory(files);
  const sha256=archive?await developerDigest(archive):await developerDirectoryHash(content);
  const report={...developerCheck(content),sha256};
  return {json:JSON.stringify(report,null,2),md:developerMarkdown(report)};
}
async function developerDirectoryHash(content:DeveloperFiles){
  const records:string[][]=[];
  for(const name of Array.from(content.keys()).sort()){
    records.push([name,await developerDigest(content.get(name)!)]);
  }
  return developerDigest(new TextEncoder().encode(JSON.stringify(records)));
}
self.onmessage=async(event:MessageEvent<{files:File[];dir:boolean}>)=>{
  try {
    self.postMessage(await developerAudit(event.data.files,event.data.dir));
  } catch {
    self.postMessage({error:'未完成检查。请核对路径、链接、重复项、编码、ZIP 完整性、格式与容量。'});
  }
};
