import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Brain } from "../.runtime-ts/sidecars/pet/lib/brain.mjs";

function isolatedApp(t) {
  const home = mkdtempSync(join(tmpdir(), "QA-Hakimi-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, "app");
  mkdirSync(cwd);
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    HOME: home,
    USERPROFILE: home,
    TEMP: home,
    TMP: home,
    ANTIGRAVITY_GEMINI_DIR: join(home, ".gemini"),
    QQ_CAT_DATA_DIR: join(home, "fixtures"),
    HAGEMI_DATA_DIR: home,
    NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
  };
  const run = (cmd, args) =>
    spawnSync(cmd, args, {
      cwd,
      env,
      encoding: "utf8",
      timeout: 15000,
      windowsHide: true,
    });
  const source = new URL("../.runtime-ts/", import.meta.url);
  function stage(name) {
    const target = join(cwd, name);
    mkdirSync(join(target, ".."), { recursive: true });
    copyFileSync(new URL(name, source), target);
  }
  return { run, stage, source, home, cwd };
}

test("history audit flags an empty repository instead of silently reporting a clean history", (t) => {
  const { run, stage, cwd } = isolatedApp(t);
  stage("scripts/privacy-scan.mjs");
  const init = run("git", ["init", "--quiet"]);
  assert.equal(init.status, 0, init.stderr);
  writeFileSync(join(cwd, "readme.txt"), "safe fixture");
  assert.equal(run("git", ["add", "readme.txt"]).status, 0);
  const scan = run(process.execPath, [
    "scripts/privacy-scan.mjs",
    "--tracked-only",
    "--history",
    "--json",
  ]);
  assert.equal(scan.status, 1, scan.stderr);
  const report = JSON.parse(scan.stdout);
  assert.equal(report.historyScanned, true);
  assert.equal(report.scanned, 1);
  assert.deepEqual(
    report.findings.map((f) => [f.kind, f.file]),
    [["history", "(git rev-list)"]],
  );
});

test("pet context honors minimal and snippet settings even for zero remaining quota", () => {
  const ai = { contextLevel: "minimal" };
  const brain = new Brain({ getSettings: () => ({ ai }), now: () => 0 });
  const context = {
    running: 0,
    quotaPercent: 0,
    title: "Fixture Title",
    agentText: "Fixture Answer",
    userText: "Fixture Question",
  };
  const minimal = brain.describe("quota_critical", context, "en");
  assert.match(minimal.situation, /Quota/);
  assert.match(minimal.facts.join("\n"), /Quota left: 0%/);
  assert.doesNotMatch(minimal.facts.join("\n"), /Fixture/);
  ai.contextLevel = "snippets";
  const full = brain.describe("talk", context, "zhs").facts.join("\n");
  for (const field of ["title", "agentText", "userText"])
    assert.ok(full.includes(context[field]));
});

test("dormant pet panel posts update status to its requester and ignores unknown events", (t) => {
  const { run, stage, source, home } = isolatedApp(t);
  stage("sidecars/pet/main.mjs");
  stage("sidecars/pet/art/rig.json");
  const renderer = "sidecars/pet/renderer/";
  for (const file of readdirSync(new URL(renderer, source)))
    if (file.endsWith(".js")) stage(renderer + file);
  const lib = "sidecars/pet/lib/";
  for (const file of readdirSync(new URL(lib, source)))
    if (file.endsWith(".mjs")) stage(lib + file);
  writeFileSync(
    join(home, "settings.json"),
    JSON.stringify({ masterEnabled: false, autoCheckUpdates: false }),
  );
  // Replace only the panel transport. Never start a real listener or load a host profile.
  const script = `
    import { PanelServer } from './sidecars/pet/lib/panel.mjs';
    let panel;
    PanelServer.prototype.start=function(){
      panel=this;
      return new Promise(()=>{});
    };
    await import('./sidecars/pet/main.mjs');
    const sent=[];
    const from={transport:{post:(target,packet)=>sent.push([target===from,packet.t,Boolean(packet.update)])}};
    panel.onMessage({type:'unknown-fixture'},from);
    panel.onMessage({type:'panelOpened'},from);
    console.log(JSON.stringify(sent));
    process.exit(0);
  `;
  const result = run(process.execPath, ["--input-type=module", "-e", script]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /started \(dormant\)/);
  assert.deepEqual(JSON.parse(result.stdout.trim().split("\n").at(-1)), [
    [true, "update", true],
  ]);
});
