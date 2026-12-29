// Optional instrumentation for the independent synthetic tests only.
// Record module and source position, never user arguments, paths to data, or file contents.
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { join, resolve } from 'node:path';
import { threadId } from 'node:worker_threads';

const output = process.env.HAKIMI_IO_PROFILE;
if (output && process.env.NODE_TEST_CONTEXT) {
  const root = resolve('.runtime-ts/src').replaceAll('\\', '/') + '/';
  const samples = new Map();
  const write = fs.writeFileSync;
  let nested = false;
  for (const method of ['readFileSync', 'writeFileSync', 'appendFileSync', 'readdirSync', 'statSync',
    'existsSync', 'mkdirSync', 'renameSync', 'rmSync', 'unlinkSync']) {
    const original = fs[method];
    fs[method] = function profiled(...args) {
      if (nested) return original.apply(this, args);
      nested = true;
      try {
        const error = {};
        Error.captureStackTrace(error, profiled);
        const caller = String(error.stack).split('\n')[1]?.replaceAll('\\', '/') || '';
        const index = caller.indexOf(root);
        if (index < 0) return original.apply(this, args);
        const site = caller.slice(index + root.length).match(/^([\w./-]+\.m?js:\d+:\d+)/);
        if (!site) return original.apply(this, args);
        const key = method + ' ' + site[1];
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
  }
  process.once('exit', () => {
    if (samples.size) write(join(output, process.pid + '-' + threadId + '.json'), JSON.stringify(Object.fromEntries(samples)));
  });
}
