import assert from 'node:assert/strict';
import {test} from 'node:test';
import {meetsMaintenanceTargets} from './maintenance-targets.mts';

test('strict maintenance rejects each outstanding target independently', () => {
  const ready = {
    files: 2,
    atLeast95: 2,
    functionsOver150: 0,
    filesWithFunctionOver1000: 0,
    emptyCatches: 0,
  };
  assert.equal(meetsMaintenanceTargets(ready), true);
  for (const patch of [
    { files: 0, atLeast95: 0 },
    { atLeast95: 1 },
    { functionsOver150: 1 },
    { filesWithFunctionOver1000: 1 },
    { emptyCatches: 1 },
  ]) {
    assert.equal(meetsMaintenanceTargets({ ...ready, ...patch }), false, JSON.stringify(patch));
  }
});
