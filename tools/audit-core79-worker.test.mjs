import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";

test("plugin host isolates failing hooks and honors disabled IDs on the next request", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "worker79-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    join(cwd, "first.mjs"),
    "export default {id:'first',hooks:{onMessage:({config})=>config.value}}",
  );
  writeFileSync(
    join(cwd, "second.mjs"),
    "export default {id:'second',hooks:{onMessage(){throw Error('fixture offline')}}}",
  );
  const worker = spawn(
    process.execPath,
    [
      fileURLToPath(
        new URL("../.runtime-ts/src/plugin-host-worker.mjs", import.meta.url),
      ),
    ],
    {
      cwd,
      windowsHide: true,
      timeout: 15000,
      env: {
        NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
        TEMP: cwd,
        TMP: cwd,
      },
    },
  );
  const closed = once(worker, "close");
  const lines = createInterface({ input: worker.stdout })[
    Symbol.asyncIterator
  ]();
  async function rpc(id, method, params) {
    worker.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    const { value, done } = await lines.next();
    assert.equal(done, false);
    const frame = JSON.parse(value);
    assert.equal(frame.id, id);
    assert.equal(frame.ok, true, frame.error);
    return frame.result;
  }
  try {
    await rpc(1, "load", { extensionsDir: cwd });
    const params = {
      hookName: "onMessage",
      configs: { first: { value: "hi" } },
    };
    const result = await rpc(2, "runHook", params);
    assert.deepEqual(result.hits, ["first"]);
    assert.deepEqual(result.results, [{ pluginId: "first", output: "hi" }]);
    assert.deepEqual(result.errors, [
      { pluginId: "second", error: "fixture offline" },
    ]);
    const next = await rpc(3, "runHook", {
      ...params,
      disabledIds: ["second"],
    });
    assert.deepEqual(next.errors, []);
    assert.deepEqual(next.results, result.results);
  } finally {
    worker.stdin.end();
    const [code] = await closed;
    assert.equal(code, 0);
  }
});
