// Windows probe processes only. The test intervals, performance.now() clock,
// sample set, assertions and exit status all stay under the original suites.
import {isMainThread} from 'node:worker_threads';
import path from 'node:path';

if (process.platform === 'win32' && isMainThread) {
  const {default: koffi} = await import('koffi');
  const winmm = koffi.load(path.join(process.env.SystemRoot, 'System32', 'winmm.dll'));
  const begin = winmm.func('unsigned int __stdcall timeBeginPeriod(unsigned int)');
  const end = winmm.func('unsigned int __stdcall timeEndPeriod(unsigned int)');
  if (begin(1) !== 0) throw Error('Windows rejected the 1 ms timer resolution request');
  process.once('exit', () => {
    if (end(1) !== 0) {
      console.error('Windows timer resolution release failed');
      process.exitCode = 1;
    }
  });
}
