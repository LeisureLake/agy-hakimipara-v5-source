import { mkdtempSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const runtimeRoot = process.env.HAKIMIPARA_TEST_STANDALONE === '1' ? '.runtime-ts' : '.runtime';
const { createExtensionPublisher }: typeof import('../core/extension-publisher.js') = await import(
  pathToFileURL(resolve(runtimeRoot, 'src/extension-publisher.js')).href
);

const id = 'demo-mod';
const rawInput = {
  files: [
    {
      path: 'demo-mod.mjs',
      content:
        'export default {id:"demo-mod",name:"Demo",version:"1.0.0",commands:{"/demo":()=>({reply:"ok"})}};',
    },
  ],
};
for (const [reason, index, status] of [
  ['downgrade', { modules: [{ id, version: '2.0.0' }] }, 409],
  [
    'same version with changed content',
    { modules: [{ id, version: '1.0.0', sha256: 'different' }] },
    409,
  ],
  ['revoked version', { revoked: [{ id, versions: ['1.0.0'] }] }, 400],
] as const) {
  test('registry rejects ' + reason + ' before any remote write', async () => {
    const reads: string[] = [];
    const publisher = createExtensionPublisher({
      probeGhTokenFn: null,
      fetcher: async (url, init) => {
        assert.equal(init.method, 'GET');
        const path = new URL(url).pathname;
        reads.push(path);
        if (path === '/user') return Response.json({ login: 'owner' });
        if (path === '/repos/owner/mods') return Response.json({ permissions: { push: true } });
        if (path.endsWith('/git/ref/heads/mods-registry'))
          return Response.json({ object: { sha: 'base' } });
        if (path.endsWith('/git/commits/base')) return Response.json({ tree: { sha: 'tree' } });
        if (path.endsWith('/git/trees/tree')) return Response.json({ tree: [] });
        if (path.endsWith('/contents/index.json'))
          return Response.json({ content: Buffer.from(JSON.stringify(index)).toString('base64') });
        throw Error('unexpected route ' + path);
      },
    });
    const result = await publisher.publishToGithub(id, {
      rawInput,
      githubToken: 'fixture',
      mode: 'direct',
      repo: 'owner/mods',
    });
    assert.equal(reads.length, 6);
    assert.equal(result.ok, false);
    assert.ok('status' in result);
    assert.equal(result.status, status);
    if (reason === 'same version with changed content') {
      assert.ok('suggestedVersion' in result);
      assert.equal(result.suggestedVersion, '1.0.1');
    }
  });
}

test('failed settings replacement removes the temporary credential file', (t) => {
  const stateDir = mkdtempSync(resolve(tmpdir(), 'publisher-test-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const destination = 'github-mod-publisher.json';
  mkdirSync(resolve(stateDir, destination));
  const publisher = createExtensionPublisher({ stateDir, probeGhTokenFn: null });
  assert.throws(
    () => publisher.updatePublishConfig({ githubToken: 'local-test-value-only' }),
    (error: NodeJS.ErrnoException) => error.syscall === 'rename',
  );
  assert.deepEqual(readdirSync(stateDir), [destination]);
});
