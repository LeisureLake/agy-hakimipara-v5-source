import fs from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import assert from "node:assert/strict";
// Run from the project root after building .runtime-ts. This is a test host only.
const commit = "8b8878eab1ced5b8e4d557e9f41afa59c7604b84";
function git(...args) {
  return execFileSync("git", ["-C", "../agyhakimipara", ...args], {
    maxBuffer: 64e6,
  });
}
assert.equal(String(git("rev-parse", "v4.9.10^{commit}")).trim(), commit);
const suites = JSON.parse(git("show", commit + ":package.json"))
  .scripts.test.split(/\s+/)
  .slice(2);
assert.equal(suites.length, 196);
assert.equal(new Set(suites).size, 196);
const manifest = JSON.parse(fs.readFileSync("regression-hashes.json"));
const files = Object.keys(manifest);
assert(suites.every((f) => files.includes(f)));
assert.equal(files.length, 202);
const input = files.map((f) => commit + ":" + f + "\n").join("");
const raw = execFileSync(
  "git",
  ["-C", "../agyhakimipara", "cat-file", "--batch"],
  { input, maxBuffer: 64e6 },
);
const blobs = new Map(),
  mismatched = [],
  eol = [],
  env = { ...process.env };
const sha = (b) => createHash("sha256").update(b).digest("hex");
const lf = (b) => Buffer.from(b.toString().replaceAll("\r\n", "\n"));
let pos = 0;
for (const f of files) {
  assert(
    f === "package.json" ||
      /^scripts\/(test-|helpers\/|fixtures\/)|^src\/core\/session-router.test.mjs$/.test(
        f,
      ),
  );
  const i = raw.indexOf(10, pos);
  const [id, type, n] = raw.subarray(pos, i).toString().split(" ");
  assert.equal(type, "blob");
  const b = raw.subarray(i + 1, i + 1 + Number(n));
  pos = i + 2 + Number(n);
  assert.equal(
    createHash("sha1")
      .update("blob " + b.length + "\0")
      .update(b)
      .digest("hex"),
    id,
  );
  blobs.set(f, b);
  const local = fs.readFileSync("compat/" + f);
  assert.equal(sha(f === "package.json" ? lf(local) : local), manifest[f]);
  if (!b.equals(local)) {
    if (lf(b).equals(lf(local))) eol.push(f);
    else mismatched.push({ file: f, tag: sha(b), local: sha(local) });
  }
}
// Include fixtures outside the compatibility manifest, even when the standalone
// package also ships a TypeScript implementation for its own benchmarks.
const fixturePaths = git("ls-tree", "-r", "--name-only", commit, "--", "scripts/fixtures", "scripts/helpers")
  .toString().trim().split(/\r?\n/);
assert.equal(fixturePaths.length, 8);
for (const f of fixturePaths) {
  assert(/^scripts\/(fixtures|helpers)\/[\w.-]+\.(mjs|json)$/.test(f));
  if (!blobs.has(f)) blobs.set(f, git("show", commit + ":" + f));
}
const fixtureHashes = Object.fromEntries(fixturePaths.map((f) => [f, sha(blobs.get(f))]));
console.log({ eol, mismatched, fixtureHashes });
// The immutable singer suite embeds a Windows filename in Python -c. MSYS
// can turn e.g. the start of a "release" directory into a carriage return.
// Match runTaggedTests on local Windows as well as hosted runners.
const hostRoot = path.join(process.env.SystemRoot || "C:/Windows", "Temp");
const scratch = fs.mkdtempSync(path.join(hostRoot, "QA-Hakimi-")),
  app = path.join(scratch, "app");
for (const k of [
  "AZURE_SPEECH_KEY",
  "AZURE_SPEECH_REGION",
  "BOT_AGY_HOME",
  "AGY_HOME",
  "ANTIGRAVITY_LS_ADDRESS",
  "ANTIGRAVITY_CSRF_TOKEN",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "ANTHROPIC_API_KEY",
  "NODE_OPTIONS",
  "NODE_TEST_CONTEXT",
])
  delete env[k];
for (const k of [
  "USERPROFILE",
  "HOME",
  "APPDATA",
  "LOCALAPPDATA",
  "XDG_CONFIG_HOME",
  "QQ_CAT_DATA_DIR",
]) {
  env[k] = path.join(scratch, k === "USERPROFILE" ? "HOME" : k);
  fs.mkdirSync(env[k], { recursive: true });
}
env.QQ_CAT_SIDECAR_MODE = "0";
// Windows desktop tooling needs native Python. The singer integration also needs POSIX symlinks.
let winEnv, mediaTemp;
const results = [],
  stamp = new Date().toISOString();
async function run(file, group) {
  const start = Date.now();
  const child = spawn(
    process.execPath,
    [
      "--import",
      pathToFileURL(path.join(scratch, "absolute-paths.mjs")).href,
      file,
    ],
    {
      cwd: app,
      env: file.includes("v462-phase2-issue254") ? env : winEnv,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 90000);
  const output = [];
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (b) => output.push(b));
  const [code, signal] = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (...args) => resolve(args));
  });
  clearTimeout(timer);
  const out = Buffer.concat(output).toString();
  const counts = Object.fromEntries(
    [
      ...out.matchAll(
        /^(?:ℹ|#)\s+(tests|pass|fail|skipped|todo|cancelled)\s+(\d+)/gm,
      ),
    ].map((m) => [m[1], Number(m[2])]),
  );
  group.push({
    file,
    code,
    signal,
    timedOut,
    durationMs: Date.now() - start,
    counts,
  });
  console.log("tag", group.length, file, code, JSON.stringify(counts));
  if (code !== 0 || timedOut || counts.skipped || counts.fail || counts.cancelled || counts.todo) {
    console.error("Failed suite", JSON.stringify(group.at(-1)));
    // Locate top-level assertions too, without printing absolute paths or fixture values.
    const suiteName = path.basename(file);
    for (const line of out.split(/\r?\n/)) {
      const pos = line.indexOf(suiteName + ':');
      if (pos < 0) continue;
      const coords = line.slice(pos + suiteName.length).match(/^:\d+(?::\d+)?/);
      if (coords) console.error("Suite location", file + coords[0]);
    }
    // Only synthetic runner output, bounded to the assertion and its location.
    const lines = out.split(/\r?\n/).filter(line =>
      /^(?:✖|not ok|\s*(?:AssertionError|Error:|at TestContext|code:|# fail|# skipped))/.test(line)
    );
    console.error(lines.slice(-12).map(line => line.slice(0, 230)).join("\n"));
  }
  if (code !== 0 || counts.skipped || file.includes("v462-phase2-issue254"))
    console.log(out.slice(0, 6000));
}
try {
  const registry = "0169d308a15d46ef653d45cd5d1766f4657e8663";
  // Windows absolute paths passed to import() need an ESM file URL.
  const loader = path.join(scratch, "absolute-paths.mjs");
  fs.writeFileSync(
    loader,
    `import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {isAbsolute} from 'node:path';
registerHooks({resolve(specifier, context, nextResolve) {
  return nextResolve(isAbsolute(specifier) ? pathToFileURL(specifier).href : specifier,context);
}});
`,
  );

  const bin = path.resolve(".data/posix-py/usr/bin");
  const key = Object.keys(env).find((k) => k.toLowerCase() === "path");
  const venv = path.join(scratch, "venv");
  execFileSync("python", ["-m", "venv", "--without-pip", venv]);
  const nativeBin = path.join(venv, "Scripts");
  fs.copyFileSync(
    path.join(nativeBin, "python.exe"),
    path.join(nativeBin, "python3.exe"),
  );
  winEnv = {
    ...env,
    [key]: nativeBin + path.delimiter + env[key],
    PYTHONUTF8: "1",
  };
  if (process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_TEMP) {
    mediaTemp = fs.mkdtempSync(path.join(fs.realpathSync.native(process.env.RUNNER_TEMP), "QA-Media-"));
    winEnv.TMP = winEnv.TEMP = mediaTemp;
  }
  env[key] = bin + path.delimiter + env[key];
  env.PYTHONUTF8 = "1";
  env.MSYS = "winsymlinks:sys";
  env.TMP = env.TEMP = path.join(scratch, "tmp");
  fs.mkdirSync(env.TMP);
  env.NO_PROXY = env.no_proxy = "127.0.0.1,localhost,::1";
  console.log(
    "Python",
    String(execFileSync("python3", ["--version"], { env })),
    registry,
  );
  for (const f of [
    "extensions/sing-cover/server/hakimi_singer.py",
    "extensions/sing-cover/index.mjs",
  ]) {
    const dest = path.join(scratch, "mods-registry-wt", f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, git("show", registry + ":" + f));
  }
  fs.cpSync(".runtime-ts", app, { recursive: true });
  for (const [f, b] of blobs)
    if (f !== "package.json") {
      const p = path.join(app, f);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, b);
    }
  for (const [f, b] of blobs)
    if (f !== "package.json")
      assert(fs.readFileSync(path.join(app, f)).equals(b));
  // Map the drive prefix in the disposable MSYS working directory.
  // Verify real link semantics before running any tests.
  const probe = `
import os,sys, tempfile,pathlib, importlib.util
from pathlib import Path
# MSYS2 mounts drives as /c, while the extracted interpreter uses /cygdrive/c.
# Resolve the actual drive root and verify identity before installing the local alias.
if sys.argv[1][1:2] == ':':
    drive = sys.argv[1][0].lower()
    candidates = [Path('/' + drive), Path('/cygdrive') / drive]
    mount = next((p for p in candidates if p.is_dir() and os.path.samefile(p, drive + ':/')), None)
    if mount is None:
        raise RuntimeError('Missing MSYS drive mount for ' + drive)
    os.symlink(mount, Path.cwd() / (drive.upper() + ':'))
spec=importlib.util.spec_from_file_location('singer',sys.argv[1])
assert spec.loader.get_data(spec.origin)==Path(sys.argv[1]).read_bytes()
with tempfile.TemporaryDirectory() as d:
 base=Path(d)
 target=base/'target'
 link=base/'link'
 target.write_text('before')
 link.symlink_to(target)
 assert link.is_symlink() and link.samefile(target) and link.read_text()=='before'
 target.write_text('after')
 assert link.read_text()=='after'
 target.unlink()
 assert link.is_symlink() and not link.exists()
 print('POSIX symlink creation, target update, and dangling link verified')
`;
  const singer = path.join(
    scratch,
    "mods-registry-wt",
    "extensions/sing-cover/server/hakimi_singer.py",
  );
  console.log(
    String(execFileSync("python3", ["-c", probe, singer], { cwd: app, env })),
  );
  // Keep short wall-clock assertions out of contention with an unrelated Node
  // process. The tag files, clocks, child deadlines and exact suite set stay intact.
  const timing = new Set([
    "scripts/test-beta86-speed-and-stability.mjs",
    "scripts/test-beta86-full-optimizations.mjs",
    // Voice commit races a real media probe against a 200 ms pre-send deadline.
    "scripts/test-v413-all-fixes-speedup-and-arch.mjs",
    // Batch 5 already races multiple delayed transcript probes internally.
    "scripts/test-client-ls-speedup-batch5.mjs",
  ]);
  for (const file of timing) {
    assert(suites.includes(file));
    await run(file, results);
  }
  const parallel = suites.filter(file => !timing.has(file));
  let index = 0;
  async function worker() {
    while (index < parallel.length) await run(parallel[index++], results);
  }
  await Promise.all([worker(), worker()]);
  for (const [f, b] of blobs)
    if (f !== "package.json")
      assert(fs.readFileSync(path.join(app, f)).equals(b));
  for (const f of [
    "extensions/sing-cover/server/hakimi_singer.py",
    "extensions/sing-cover/index.mjs",
  ])
    assert(
      fs
        .readFileSync(path.join(scratch, "mods-registry-wt", f))
        .equals(git("show", registry + ":" + f)),
    );
  assert.deepEqual(results.map((r) => r.file).sort(), [...suites].sort());
  const skipped = results.reduce((n, r) => n + (r.counts.skipped || 0), 0);
  const passed = results.filter((r) => r.code === 0 && !r.timedOut).length;
  fs.writeFileSync(
    "dist/tag-4910-with-singer.json",
    JSON.stringify(
      { stamp, commit, registry, eol, mismatched, fixtureHashes, passed, skipped, results },
      null,
      2,
    ),
  );
  console.log("PASS", passed, "/", suites.length);
  if (
    passed !== 196 ||
    skipped ||
    results.some((r) => r.counts.fail || r.counts.cancelled || r.counts.todo)
  )
    process.exitCode = 1;
} finally {
  if (mediaTemp) fs.rmSync(mediaTemp, { recursive: true, force: true, maxRetries: 5 });
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
}
