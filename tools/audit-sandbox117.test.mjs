import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createPluginRuntime} from '../.runtime-ts/src/v5/plugin-transport.js';

function runtime(t, scripts) {
  const logs=[];
  const rt=createPluginRuntime({
    callTimeoutMs:5000, log:line=>logs.push(line),
    spawnWorker:()=>{
      const proc=spawn(process.execPath,['-e',scripts.shift()],{windowsHide:true});
      // Acknowledge stderr before letting this fixture exit, regardless of pipe scheduling.
      proc.stderr.once('data',()=>proc.stdin.end());
      return proc;
    },
  });
  t.after(()=>rt.killChild());
  return {rt,logs};
}

test('sandbox exit exposes pending method and bounded error category without plugin text', async t=>{
  const {rt,logs}=runtime(t,[
    "process.stdin.on('end',()=>process.exit(1)).once('data',()=>process.stderr.write('Error [ERR_ACCESS_DENIED]: private117\\n'))",
    "process.stdin.once('data',()=>process.exit(1))",
  ]);
  const failed=await Promise.allSettled([
    rt.dispatch('runAction',{actionId:'private117'}),rt.dispatch('runHook',{ctx:{text:'private117'}})
  ]);
  for(const result of failed){
    assert.equal(result.status,'rejected');
    assert.match(result.reason.message,/plugin sandbox exited \(1\).*runAction.*runHook.*ERR_ACCESS_DENIED/);
    assert.doesNotMatch(result.reason.message,/private117/);
  }
  assert.doesNotMatch(logs.join(' '),/private117/);
  await assert.rejects(rt.dispatch('load'),/plugin sandbox exited \(1\).*load.*stderr=none/);
});

test('missing sandbox executable reports spawn code without embedding private path',async t=>{
  const rt=createPluginRuntime({
    callTimeoutMs:5000, log:()=>{},
    spawnWorker:()=>spawn('missing-private117-executable',[],{windowsHide:true}),
  });
  t.after(()=>rt.killChild());
  await assert.rejects(rt.dispatch('ping'),err=>{
    assert.match(err.message,/ENOENT/);
    assert.doesNotMatch(err.message,/private117/);
    return true;
  });
});
