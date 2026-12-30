// Run only from an authorized desktop child. No model submission or CLI fallback.
const report = {ok:false,stage:'approval',count:0,catalogCount:0,sameIds:false};
async function verify(){
  if(process.argv.length!==3 || process.argv[2]!=='--live')return;
  report.stage='load';
  const runner=await import('../.runtime-ts/src/client-ls-runner.js');
  report.stage='authorization';
  if(runner.getClientLsHostStatus().source!=='environment')return;
  report.stage='workspace';
  const endpoint=await runner.discoverClientLanguageServer({force:true});
  if(endpoint?.source!=='explicit-host')return;
  report.stage='catalog';
  const api=await import('../.runtime-ts/src/client-ls/model-catalog-and-bootstrap.js');
  const {models}=await api.fetchClientCascadeModelCatalog(endpoint,{force:true});
  const direct=new Set(models.map(row=>row.id));
  report.catalogCount=direct.size;
  report.stage='probe';
  const rows=await runner.probeClientLsAvailableModels({force:true,log(message){
    const code=message.match(/^\[client-ls\] models (unavailable|empty|rpc_failed|ready)\b/)?.[1];
    if(code)report.stage=code;
  }});
  // Historical API returns the array directly, never {ok,models}.
  if(!Array.isArray(rows)){report.stage='invalid_shape';return;}
  const ids=new Set(rows.map(row=>row.id));
  report.count=ids.size;
  report.sameIds=direct.size===ids.size && [...ids].every(id=>direct.has(id));
  if(!ids.size)return;
  if(!report.sameIds){report.stage='catalog_changed';return;}
  report.stage='passed';
  report.ok=true;
}
try { await verify(); }
catch { report.error='verification_failed'; }
console.log(JSON.stringify(report));
if(!report.ok)process.exitCode=1;
