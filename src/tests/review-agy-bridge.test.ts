import assert from 'node:assert/strict';
import test from 'node:test';
import type { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const { AgyApiClient }: typeof import('../core/agy-client.js') =
  await import(pathToFileURL(resolve('.runtime-ts/src/agy-client.js')).href);

type Reply = (error: Error | null, output: string) => void;

function catalogProbe(handler: (reply: Reply) => void) {
  // Mimic only the UTF-8 callback overload used by the model catalog.
  const run = (_binary: string, args: string[], _options: object, reply: Reply) => {
    assert.deepEqual(args, ['models']);
    handler(reply);
  };
  return new AgyApiClient({
    backendMode: 'agy-cli', binaryPath: process.execPath, warmPoolEnabled: false,
    execFileImpl: run as unknown as typeof execFile,
  });
}

test('AGY retries launcher replacement once and shares discovery without sharing mutable results', async () => {
  let attempts = 0;
  const client = catalogProbe(reply => {
    if (++attempts === 1) reply(Object.assign(new Error('updating'), { code: 'ENOENT' }), '');
    else reply(null, 'model-a\tAlpha');
  });
  const [a, b] = await Promise.all([client.fetchAvailableModels(), client.fetchAvailableModels()]);
  assert.equal(a.source, 'agy-cli');
  a.models[0]!.name = 'local';
  assert.equal(b.models[0]?.name, 'Alpha');
  const cached = await client.fetchAvailableModels();
  assert.equal(cached.probed, true);
  assert.equal(cached.models[0]?.name, 'Alpha');
  assert.equal(attempts, 2);
});

test('AGY delayed results cannot overwrite a newer forced refresh', async () => {
  const replies: Reply[] = [];
  const client = catalogProbe(reply => replies.push(reply));
  const old = client.fetchAvailableModels();
  const fresh = client.fetchAvailableModels({ force: true });
  replies[1]!(null, 'model-b\tBeta');
  assert.equal((await fresh).models[0]?.id, 'model-b');
  replies[0]!(null, 'model-a\tAlpha');
  assert.equal((await old).models[0]?.id, 'model-a');
  assert.equal((await client.fetchAvailableModels()).models[0]?.id, 'model-b');
  assert.equal(replies.length, 2);
});

test('AGY permanent errors keep a short, explicitly unprobed fallback', async () => {
  let attempts = 0;
  const client = catalogProbe(reply => {
    attempts++;
    reply(Object.assign(new Error('denied'), { code: 'EACCES' }), '');
  });
  await client.fetchAvailableModels();
  const cached = await client.fetchAvailableModels();
  assert.equal(cached.source, 'fallback');
  assert.equal(cached.probed, false);
  assert.equal(attempts, 1);
});
