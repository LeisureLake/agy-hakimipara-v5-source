// Optional instrumentation for the independent synthetic tests only.
// Record module and source position, never user arguments, paths to data, or file contents.
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import workers, { threadId } from 'node:worker_threads';

const output = process.env.HAKIMI_IO_PROFILE;
const scenario = process.env.HAKIMI_IO_SYNTHETIC;
if (output && (process.env.NODE_TEST_CONTEXT || scenario==='bridge-full' || scenario==='bridge-lite')) {
  const root = resolve(import.meta.dirname,'../.runtime-ts/src').replaceAll('\\', '/') + '/';
  const samples = new Map();
  const write = fs.writeFileSync;
  const hashes = new Map();
  const read = fs.readFileSync;
  let nested = false;
  for (const method of ['accessSync','appendFileSync','chmodSync','closeSync','copyFileSync','existsSync','fstatSync','fsyncSync','linkSync','lstatSync','mkdirSync','mkdtempSync','openSync','readSync','readFileSync','readdirSync','realpathSync','realpathSync.native','renameSync','rmSync','rmdirSync','statSync','statfsSync','unlinkSync','writeFileSync']) {
    const target=method.endsWith('.native')?fs.realpathSync:fs;
    const prop=method.split('.').at(-1);
    const original = target[prop];
    target[prop] = function profiled(...args) {
      if (nested) return original.apply(this, args);
      nested = true;
      try {
        const error = {};
        Error.captureStackTrace(error, profiled);
        const lines=String(error.stack).replaceAll('\\','/').replace(/\.js\?quota91:/g,'.js:').split('\n').slice(1);
        // The scenario's transparent FS spy and Node mock proxy precede the real application call.
        let frame=0;
        if(lines[0]?.includes('/tools/audit-io-scenarios91.test.mjs:')){
          frame++;
          while(lines[frame]?.includes('node:internal/test_runner/mock/'))frame++;
        }
        const caller=lines[frame]||'';
        const index = caller.indexOf(root);
        if (index < 0) return original.apply(this, args);
        const site = caller.slice(index + root.length).match(/^([\w./-]+\.m?js:\d+:\d+)/);
        if (!site) return original.apply(this, args);
        const mod=site[1].split(':')[0];
        if (!hashes.has(mod)) {
          hashes.set(mod,createHash('sha256').update(read(join(root,mod))).digest('hex'));
        }
        const frames=lines.slice(frame).map(line=>{
          const offset=line.indexOf(root);
          return offset<0?null:line.slice(offset+root.length).match(/^([\w./-]+\.m?js:\d+:\d+)/)?.[1];
        }).filter(Boolean);
        const key=method+' '+site[1]+'|'+frames.reverse().join('>');
        let bucket = samples.get(key);
        if (!bucket) samples.set(key, bucket = []);
        const start = performance.now();
        try {
          return original.apply(this, args);
        } finally {
          bucket.push(Math.round((performance.now() - start) * 1000));
        }
      } finally {
        nested = false;
      }
    };
    Object.assign(target[prop],original);
  }
  // A few product workers intentionally start with an empty execArgv. In the
  // explicit synthetic sampling run only, preload this observer in those workers.
  if (threadId===0 && process.env.HAKIMI_IO_WORKERS==='1') {
    const Worker=workers.Worker;
    workers.Worker=class extends Worker {
      constructor(source,options) {
        const task=options?.workerData;
        const eligible=task?.wallpaperJob===true||task?.kind==='extract-tar-gz';
        const settings=eligible&&options.execArgv?.length===0?
          {...options,execArgv:['--import',import.meta.url]}:options;
        super(source,settings);
      }
    };
  }
  process.getBuiltinModule('node:module').syncBuiltinESMExports();
  process.once('exit', () => {
    if (!samples.size) return;
    const name=join(output,randomUUID()+'-'+process.pid+'-'+threadId);
    const entry=/^(?:audit-|review-)?[\w.-]+\.(?:js|mjs)$/.test(process.argv[1]?.split(/[\\/]/).at(-1)) ?
      process.argv[1].split(/[\\/]/).at(-1) : 'worker';
    write(name+'.meta',JSON.stringify({entry,scenario:scenario==='bridge-full'||scenario==='bridge-lite'?scenario:'suite',
      hashes:Object.fromEntries(hashes)}));
    write(name+'.json', JSON.stringify(Object.fromEntries(samples)));
  });
}
