import {test} from 'node:test';
import assert from 'node:assert/strict';
import {developerAssets} from '../dist/developer-kit.js';
import {developerFiles,developerMarkdownKit} from '../dist/developer-guide.js';

test('both AI guides preserve the template file set and document the installable SDK example',async()=>{
  const kit=await developerAssets('5.0.0-rc.2');
  const sample=kit.sdk['session-counter.mjs'];
  assert.ok(sample.includes('/计数'));
  for(const language of ['ts','js']){
    const guide=developerMarkdownKit(kit,language,'');
    const files=[...guide.matchAll(/^### FILE (.+)$/gm)].map(m=>m[1]);
    assert.equal(files.length,20);
    assert.equal(new Set(files).size,20);
    assert.ok(guide.split('### FILE docs/API.md')[1].split('### FILE ')[0].includes(sample.trim()));
    assert.equal(developerFiles(kit,language,'',true)['session-counter.mjs'],sample);
    assert.ok(files.includes(language==='ts'?'index.ts':'index.mjs'));
  }
});
