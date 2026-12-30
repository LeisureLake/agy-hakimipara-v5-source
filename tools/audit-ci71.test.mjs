import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

for (const config of [{ HAKIMI_STRICT_NO_SKIP: '1' }, { HAKIMI_TEST_GIT_REPO: 'no-repo-needed' }]) {
  test(Object.keys(config)[0] + ' rejects --allow-skip before starting a suite', () => {
    const result = spawnSync(process.execPath, ['.runtime-ts/scripts/run-tests.mjs', '--allow-skip'], {
      env: { ...process.env, GITHUB_ACTIONS: 'true', HAKIMI_STRICT_NO_SKIP: '0', ...config },
      encoding: 'utf8', timeout: 5000, windowsHide: true,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--allow-skip is incompatible/);
    assert.equal(result.stdout, '');
  });
}
