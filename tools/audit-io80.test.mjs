import assert from "node:assert/strict";
import fs from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { createBiliInbox } from "../.runtime-ts/src/v5/bili-inbox.js";
import { handleSocialVoice } from "../.runtime-ts/src/v5/social-voice.js";
import { tryIncrementalPatchToStaging } from "../.runtime-ts/src/v5/update-incremental.js";
import { rollbackTrackedFiles } from "../.runtime-ts/src/v5/update-io.js";
import { MINIMAL_CORE_VERIFY_FILES } from "../.runtime-ts/src/install-manifest.js";

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), "io80-"));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
  return root;
}

test("image preflight rejects absent, directory, empty and oversized files before any account lookup", async (t) => {
  const root = fixture(t);
  const file = join(root, "sample.png");
  let lookups = 0;
  const { uploadImage } = createBiliInbox({
    loadStoredCred() {
      lookups++;
      return null;
    },
  });
  await assert.rejects(uploadImage(file), /图片文件不存在/);
  await assert.rejects(uploadImage(root), /图片文件不存在/);
  fs.writeFileSync(file, "");
  await assert.rejects(uploadImage(file), /图片文件为空/);
  fs.truncateSync(file, 15 * 1024 * 1024 + 1);
  await assert.rejects(uploadImage(file), /超过 15MB/);
  assert.equal(lookups, 0);
  fs.writeFileSync(file, "example");
  await assert.rejects(uploadImage(file), /尚未连接/);
  assert.equal(lookups, 1);
});

test("concurrent previews preserve binary data, remove only their own files and report missing output", async (t) => {
  const root = fixture(t);
  async function run(text) {
    const filePath = join(root, text);
    const data = Buffer.from([0, 255, text.length]);
    if (text !== "missing") await fs.promises.writeFile(filePath, data);
    let reply;
    const handled = await handleSocialVoice(
      {
        STATE_DIR: root,
        normalizeTtsConfig: (item) => item,
        synthesizeSpeech: async () => ({
          filePath,
          bytes: data.length,
          mimeType: "audio/wav",
        }),
      },
      { headers: {}, method: "POST" },
      { pathname: "/api/voice/tts/preview" },
      {
        readBody: async () => ({ text }),
        sendJson: (result, status = 200) => {
          reply = { ...result, status };
        },
      },
    );
    assert.equal(handled, true);
    if (text === "missing") return assert.equal(reply.status, 400);
    assert.equal(reply.status, 200);
    assert.equal(reply.audioBase64, data.toString("base64"));
  }
  await Promise.all(["alpha", "beta", "missing"].map(run));
  assert.deepEqual(fs.readdirSync(root), []);
});

test("rollback never deletes files added concurrently to a tracked directory", async (t) => {
  const root = fixture(t);
  const child = join(root, "child");
  const file = join(child, "mine");
  fs.mkdirSync(child);
  fs.writeFileSync(file, "old");
  const errors = await rollbackTrackedFiles(
    { createdFiles: [file], createdDirs: [child], overwritten: [] },
    root,
    root,
    async ({ kind }) => {
      if (kind === "createdDir")
        await fs.promises.writeFile(join(child, "other"), "new");
    },
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(fs.readdirSync(child), ["other"]);
});

test("incremental staging validates legacy and full layouts before fetching, including missing and empty entries", async (t) => {
  const baseDir = fixture(t);
  const pkg = join(baseDir, "package.json");
  let requests = 0;
  const run = () =>
    tryIncrementalPatchToStaging(
      {
        baseDir,
        tmpBase: baseDir,
        slug: "test/test",
        baseSha: "1".repeat(40),
        headSha: "2".repeat(40),
        fetchImpl: async () => {
          requests++;
          return new Response("", { status: 404 });
        },
      },
      ["src"],
    );
  for (const parts of MINIMAL_CORE_VERIFY_FILES) {
    const file = join(baseDir, ...parts);
    fs.mkdirSync(dirname(file), { recursive: true });
    fs.writeFileSync(file, "data");
  }
  assert.equal(await run(), null);
  assert.equal(requests, 0);
  fs.writeFileSync(pkg, '{"version":"2.0.0"}');
  assert.equal(await run(), null);
  assert.equal(requests, 1);
  fs.writeFileSync(pkg, '{"version":"5.0.0"}');
  assert.equal(await run(), null);
  assert.equal(requests, 1);
  fs.writeFileSync(pkg, '{"version":"2.0.0"}');
  fs.writeFileSync(join(baseDir, ...MINIMAL_CORE_VERIFY_FILES.at(-1)), "");
  assert.equal(await run(), null);
  assert.equal(requests, 1);
});
