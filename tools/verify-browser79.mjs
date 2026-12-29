// Exercise the actual packaged scripts. No live profile, bridge, browser port or external requests.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const browser =
  process.env.CHROME_PATH ||
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : "google-chrome");
const root = resolve(".runtime-ts/public");
const read = (name) => readFileSync(join(root, name), "utf8");
const scripts = new Set();
const head =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline' file:; style-src 'unsafe-inline' file:; img-src data: file:; font-src file:; connect-src 'none'; form-action 'none'\">" +
  '<script>window.failures=[];window.addEventListener("error",e=>{if(e.message) failures.push(e.message)});' +
  'window.addEventListener("unhandledrejection",e=>failures.push(String(e.reason)));' +
  `window.requests=[];
window.fetch=async(url,options={})=>{
  url=String(url);
  requests.push({url,body:String(options.body||'')});
  const reply={ok:true,data:{},config:{},items:[],messages:[],sessions:[],roles:[],groups:[],friends:[]};
  if(url.includes('api/ui-prefs/bg')) Object.assign(reply,{hasBg:true,dataUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='});
  else if(url.includes('api/ui-prefs')) reply.hasCustomBg=true;
  if(url.includes('/system/stability-diagnostics')) reply.diagnostics={memoryHealth:{warnings:['fixture']}};
  return Response.json(reply);
};</script>`;
const html = read("console.html")
  .replace(/<!-- @include (partials\/[\w-]+\.html) -->/g, (_, name) =>
    read(name),
  )
  .replace(/(src|href)="\/((?:views|styles)\/[\w.-]+)"/g, (_, key, name) => {
    const url = pathToFileURL(join(root, name)).href;
    if (key === "src") scripts.add(url);
    return key + '="' + url + '"';
  })
  .replace("<head>", "<head>" + head);

// This function runs in the disposable page, with the same form and route bindings as production.
async function exercise() {
  const byId = (id) => document.getElementById(id);
  const check = (test, label) => {
    if (!test) throw Error(label || "failed");
  };
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function until(condition, label) {
    for (let i = 0; i < 80; i++) {
      if (condition()) return;
      await pause(20);
    }
    throw Error(label);
  }
  const problems = [];
  let passed = 0;
  async function test(name, fn) {
    try {
      await fn();
      passed++;
    } catch (error) {
      problems.push([name, error.stack.slice(0, 180)]);
    }
  }
  await test("session row", () => {
    const html = renderSessionRow(
      {
        key: "private:42",
        kind: "private",
        isOwner: true,
        displayName: "<Alice>",
        session: {},
      },
      {},
    );
    check(
      html.includes("&lt;Alice&gt;") && html.includes("私聊"),
      html.slice(0, 90),
    );
  });
  await test("preset comparison", () => {
    check(matchesV2CustomPreset({}, { socialV2: {} }));
    check(
      !matchesV2CustomPreset({ wake: { maxWakePerHour: 2 } }, { socialV2: {} }),
      "mismatch",
    );
  });
  await test("pet download", () => {
    renderPetFloatStatus({
      ok: true,
      sidecar: {
        desktop: {
          installing: true,
          progress: { phase: "download", received: 4, total: 10 },
        },
      },
    });
    check(byId("petFloatRuntimePill").textContent.includes("40%"));
  });
  await test("usage chart", () => {
    renderUsageChart({
      buckets: [
        { t: 1000, calls: 3 },
        { t: 2000, calls: 10 },
      ],
    });
    usageScrubPinnedTs = 2000;
    applyUsageScrubState();
    check(usageChartRuntime.scrubGroup.getAttribute("opacity") === "1");
    usageScrubPinnedTs = null;
    applyUsageScrubState();
    check(
      usageChartRuntime.scrubGroup.getAttribute("opacity") === "0",
      "reset",
    );
  });
  await test("wake monitor", async () => {
    await renderV2WakeMonitor({ useCache: false });
    check(
      byId("v2WakeMonitorSummary").textContent.includes("0 / 0"),
      byId("v2WakeMonitorSummary").textContent,
    );
  });
  await test("studio defaults", async () => {
    byId("studioAutoSelfRef").checked = false;
    await loadAgyStudioConfig();
    check(byId("studioAutoSelfRef").checked);
  });
  await test("video mute", () => {
    showDouyinActionResult("mute", "", {}, "", "");
    check(byId("dyActionFeedback").textContent.includes("已将视频静音"));
  });
  await test("webhook label", () => {
    renderWhaleWechatPanel(
      { endpoints: { localWebhookUrl: "example.local" } },
      { fillForm: true },
    );
    check(byId("wxWhaleLocalUrl").textContent.includes("example.local"));
  });
  await test("LS bench", async () => {
    await runClsBench(false);
    check(
      byId("ovClientLsSpeedupDrawer").open && !byId("btnOvClsPing").disabled,
    );
  });
  await test("new custom preset", async () => {
    await applyV2WakeEcoPreset("custom");
    check(v2PresetEditorState.mode === "create");
    closeV2PresetEditor();
  });
  await test("ignore duplicate events", () => {
    const seq = liveLastSeq + 1;
    handleLiveEvent({ type: "model_changed", seq, ts: 123, model: "demo" });
    handleLiveEvent({ type: "model_changed", seq, ts: 456, model: "ignored" });
    check(liveLastSeq === seq && liveLastEventAt === 123);
  });
  await test("session drawer", async () => {
    activeSessionDrawerKey = "private:42";
    const start = sessionDrawerLoadSeq;
    await loadSessionDrawerData("private:43");
    check(sessionDrawerLoadSeq === start);
    await loadSessionDrawerData(activeSessionDrawerKey);
    check(sessionDrawerLoadSeq === start + 1);
    check(
      requests.some((r) => r.url.includes("socialV2/state?key=private%3A42")),
    );
    check(
      !requests.some((r) => r.url.includes("socialV2/state?key=private%3A43")),
    );
  });
  await test("oversized dictionary", () => {
    const transfer = new DataTransfer();
    const chunk = new Blob([new Uint8Array(1024 * 1024)]);
    transfer.items.add(new File(Array(25).fill(chunk), "dictionary.json"));
    const input = byId("v2IdiomDictFileInput");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
    check(byId("v2IdiomMsg").textContent.includes("24MB"));
  });
  await test("empty persona", () => {
    byId("coCreatePromptInput").value = "";
    byId("coCreateRunBtn").click();
    check(byId("coCreateStatusMsg").textContent.includes("请填写"));
  });
  await test("wallpaper hydration", () =>
    check(document.documentElement.dataset.hasCustomBg === "1"));
  await test("fallback model", () => {
    renderExternalApiPanel({ externalApi: { autoFallbackOnQuota: true } });
    check(byId("obAutoFallbackOnQuota").checked);
  });
  await test("empty outfit", () => {
    byId("refOutfitExtractBtn").click();
    check(byId("refOutfitMsg").textContent.includes("请先选择"));
  });
  await test("SQL diagnostics", async () => {
    byId("btnOvStabRefresh").click();
    await until(
      () => byId("ovStabBadge").textContent.includes("预警 (1)"),
      "stability warning count",
    );
  });
  await test("remote transport", () => {
    updateDouyinRemoteButtonStates(
      { connected: true },
      { hasVideo: true, paused: true, muted: false },
    );
    check(dyLastConnected && dyLastPaused);
  });
  await test("block duplicate publish", async () => {
    const state = ensureModPublishState();
    state.busy = true;
    try {
      check((await submitModToGithub()) === null);
      check(!requests.some((r) => r.url.includes("/market/publish") && r.body));
    } finally {
      state.busy = false;
    }
  });
  await test("repel overlapping nodes", () => {
    const nodes = [0, 1].map((x) => ({
      type: "person",
      radius: 6,
      x,
      y: 0,
      vx: 0,
      vy: 0,
    }));
    separateStarNodes(nodes, 2);
    check(nodes[0].x < 0 && nodes[1].x > 1);
  });
  await test("live backend", () => {
    applyLiveStatusSnapshot({ backend: "client-ls" });
    check(currentBackend === "client-ls");
  });
  await test("extension toggle", async () => {
    const body = document.createElement("div");
    const button = document.createElement("button");
    button.dataset.mktToggle = "sample";
    button.dataset.next = "1";
    body.append(button);
    await handleMarketAction(body, button);
    const post = requests.find(
      (r) => r.url.includes("/extensions/toggle") && r.body,
    );
    const payload = JSON.parse(post.body);
    check(
      payload.id === "sample" && payload.enabled === true && !button.disabled,
    );
  });
  await test("owner defaults", () => {
    renderOwnerSignals({ configured: false });
    check(byId("v2OpGateBadge").textContent === "待配置");
  });
  await test("range motion cleanup", () => {
    const motion = new RangeMotion();
    const slider = byId("smhThresholdSlider");
    const state = motion.getState(slider, slider);
    state.hovered = true;
    motion.activeSet.add(slider);
    motion.step(performance.now());
    check(state.sx > 1);
    state.hovered = false;
    motion.activeSet.clear();
  });
  await test("memory audit", async () => {
    const seq = memV20ReqSeq;
    await loadMemV20Tab();
    check(
      memV20ReqSeq === seq + 1 &&
        requests.some((r) => r.url.includes("/memory-v2/v20-hub?")),
    );
  });
  await test("excluded autosave", () => {
    const input = document.createElement("input");
    input.dataset.noAutosave = "1";
    input.id = "fixtureExcluded";
    byId("section-social-v2").append(input);
    const ev = { type: "change", target: input };
    onV2ConfigEdit(ev);
    check(ev.__v2AutoSaveHandled && !v2Dirty.has(input.id));
    input.remove();
  });
  const ext = {
    id: "sample",
    name: "Sample Demo",
    capabilities: ["fixture"],
    enabled: true,
  };
  await test("market detail", () => {
    marketState.list = [ext];
    const details = new OpsMarketDetails({ escHtml: esc });
    check(details.buildMarketDetailViewData(ext.id).item === ext);
    check(details.buildMarketDetailViewData("missing") === null);
  });
  await test("installed capsule", () => {
    window.__installedExtensionsMap.set(ext.id, ext);
    renderExtensionCapsulePage(ext.id);
    check(byId("extCapsulePage").textContent.includes(ext.name));
  });
  await test("extension search", () => {
    const hits = collectDynamicExtensionSearchMatches("sample");
    check(JSON.stringify(hits).includes(ext.name));
  });
  await test("member archive", () => {
    const profile = {
      groupId: "11",
      userId: "12",
      nickname: "Alice",
      tags: ["sample"],
    };
    const details = { profile, publicFacts: [{ id: 4, content: "fact" }] };
    memUiState.memberDetail = details;
    const view = buildMemberView(profile, false);
    const pane = document.createElement("div");
    mountMemberView(pane, view, "<p>Detail</p>");
    check(pane.textContent.includes("Detail"));
    let reloads = 0;
    const archive = createDetailFactAction(
      profile,
      () => reloads++,
      () => {},
      pane,
    );
    archive({ action: "archive", id: 4 });
    check(
      !reloads &&
        !details.publicFacts.length &&
        details.archivedFacts[0].id === 4,
    );
  });
  await test("close preview", () => {
    renderSoulMarketPreviewDrawer(null);
    check(byId("soulMarketPreviewBox").hidden && !soulMarketCurrentPreview);
  });
  await test("strategy autosave", async () => {
    const start = requests.length;
    byId("smhStrategySelect").dispatchEvent(new Event("change"));
    await until(
      () =>
        requests
          .slice(start)
          .some(
            (r) =>
              r.url.includes("/small-model-hub") &&
              r.body &&
              JSON.parse(r.body).semanticAux,
          ),
      "strategy save payload",
    );
  });
  await test("pointer motion", async () => {
    const card = document.createElement("section");
    card.className = "card";
    document.body.prepend(card);
    try {
      await until(() => {
        card.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            clientX: 50,
            clientY: 20,
          }),
        );
        return card.style.getPropertyValue("--lit-o") === "0.18";
      }, "card hover spotlight");
    } finally {
      card.remove();
    }
  });
  await test("page transition", () => {
    const card = document.createElement("section");
    card.className = "card";
    card.dataset.page = "demo";
    card.innerHTML = '<button id="ghostTarget">Fixture</button>';
    document.body.prepend(card);
    spawnOutgoingPageGhosts("demo");
    const ghost = document.querySelector(".lg-page-exit-ghost");
    check(ghost?.inert && !ghost.querySelector("[id]"));
    card.remove();
  });
  await test("cancel restart", async () => {
    const confirm = window.uiConfirm;
    let prompted = false;
    window.uiConfirm = async () => {
      prompted = true;
      return false;
    };
    try {
      byId("refreshConsole").click();
      await pause(20);
      check(prompted && !requests.some((r) => r.url.includes("api/restart")));
    } finally {
      window.uiConfirm = confirm;
    }
  });
  await test("effort save", async () => {
    const start = __msSaveSeq;
    await saveModelAndEffortNow();
    check(
      __msSaveSeq === start + 1 &&
        byId("dshEffortMsg").textContent.includes("已自动保存"),
    );
    check(
      requests.some(
        (r) =>
          r.url.includes("/engine/model") &&
          r.body &&
          JSON.parse(r.body).reasoningEffort,
      ),
    );
  });
  await test("linked groups", async () => {
    const button = document.createElement("button");
    button.dataset.lgToggle = "demo";
    byId("memLgList").append(button);
    button.click();
    await until(
      () => byId("memLgStatusMsg").textContent.includes("已更新"),
      "link toggle feedback",
    );
  });
  await test("workspace", async () => {
    await window.__hakimiOpsHub.loadSessionWorkspaceIntoDrawer("private:42");
    check(
      byId("sdModelSelect").options[0].textContent.includes("跟随全局默认"),
    );
  });
  await test("remote sidebar preferences", () => {
    const sidebar = window.__catSidebarPrefs;
    const initial = sidebar.get();
    try {
      sidebar.applyFromRemote({
        mode: "drawer",
        activeDrawerModule: "daily",
        orderByModule: { daily: [" overview ", "", "sessions"] },
        expandedByModule: { daily: true },
        hiddenPlugins: [" demo ", "", "demo", "second"],
        disabledFeatures: [" ", " feature "],
      });
      const snapshot = sidebar.get();
      check(
        snapshot.mode === "drawer" && snapshot.activeDrawerModule === "daily",
        "drawer state",
      );
      check(
        snapshot.orderByModule.daily.join() === "overview,sessions" &&
          snapshot.expandedByModule.daily,
        "module order",
      );
      check(
        snapshot.hiddenPlugins.join() === "demo,second" &&
          snapshot.disabledFeatures.join() === "feature",
        "normalize hidden items",
      );
      sidebar.applyFromRemote({ mode: "invalid", hiddenPlugins: null });
      check(
        sidebar.get().mode === "drawer" &&
          sidebar.get().hiddenPlugins.length === 2,
        "ignore invalid patch",
      );
    } finally {
      sidebar.applyFromRemote(initial);
    }
  });
  await test("Qzone reply limits", async () => {
    const field = byId("qzMaxRepliesPerFeed");
    for (const [value, expected] of [
      ["0", 0],
      ["", 2],
    ]) {
      field.value = value;
      const start = requests.length;
      await saveQzoneConfigFromUi();
      const sent = requests
        .slice(start)
        .filter((r) => r.url.includes("/qzone/config") && r.body);
      check(sent.length === 1, "one save per submission");
      check(
        JSON.parse(sent[0].body).config.maxRepliesPerFeed === expected,
        "distinguish zero from missing",
      );
      check(byId("qzStatusMsg").classList.contains("ok"), "save confirmation");
    }
  });
  return { width: innerWidth, passed, problems, failures: window.failures };
}
// Load the shipping files in the injector's order as separate script URLs so
// V8 records their original per-file offsets. Only the host binding is local.
function petPage() {
  const dir = resolve(".runtime-ts/sidecars/pet");
  // Read the packaged manifest, without resolving any live user's artwork.
  const injector = readFileSync(join(dir, "lib/renderer-source.mjs"), "utf8");
  const manifest = injector.match(/const FILES\s*=\s*\[([^\]]+)\]/)?.[1];
  assert.ok(manifest, "pet renderer manifest not found");
  const files = manifest.split(",").map((entry) => {
    const name = entry.trim().match(/^['"]([\w-]+\.js)['"]$/)?.[1];
    assert.ok(name, "unexpected renderer entry " + entry);
    return join(dir, "renderer", name);
  });
  const rigData = JSON.parse(readFileSync(join(dir, "art/rig.json"), "utf8"));
  const prefix =
    "const HAGEMI=" +
    JSON.stringify({ rigData, outfits: { winter: {} } }).replaceAll(
      "<",
      "\\u003c",
    ) +
    ";";
  const scripts = new Set(files.map((path) => pathToFileURL(path).href));
  const html =
    '<!doctype html><head><meta charset="utf-8">' +
    head +
    "<script>" +
    prefix +
    "</script></head><body>" +
    [...scripts].map((url) => '<script src="' + url + '"></script>').join("") +
    "</body>";
  return { scripts, html, exercise: exercisePet };
}

async function exercisePet() {
  const check = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const hosts = [];
  check(!window.failures.length, JSON.stringify(window.failures));
  for (const options of [
    {},
    { desktop: true },
    { standalone: true },
    { embedded: true },
  ]) {
    const events = [];
    const state = new PetSessionState();
    const base = createPetBase(
      (message) => events.push(message),
      options,
      state,
      () => runtime.lifecycle.dispose(),
    );
    const runtime = new PetRuntime(base, state);
    const pet = createPetMount(runtime);
    const host = document.getElementById("hagemi-pet-host");
    try {
      const ready = events.find((event) => event.type === "ready");
      check(ready?.host === host.dataset.home, "ready host");
      hosts.push(ready.host);
      pet.receive({ t: "hello", settings: { size: "s" } });
      pet.receive({ t: "facts", state: "idle", quota: "critical" });
      pet.receive({ t: "react", state: "gift", ms: 500 });
      const frame = pet.animator.update(0.016, 1, { vx: 300, vy: -120 });
      check(
        frame.activeName === "gift" && Number.isFinite(frame.P.shiftX),
        "animation override",
      );
      check(
        Number.isFinite(pet.position.x) && Number.isFinite(pet.position.y),
        "initial layout",
      );
      pet.openPanel("about");
      pet.receive({
        t: "update",
        update: { phase: "checking", currentVersion: "5.0.0" },
      });
      const card = state.updateCard;
      check(card.querySelector(".update-button").disabled, "checking lock");
      pet.receive({
        t: "update",
        update: {
          phase: "available",
          currentVersion: "5.0.0",
          latestVersion: "5.1.0",
          canInstall: true,
        },
      });
      check(
        card.querySelector(".update-version").textContent === "v5.0.0",
        "current version",
      );
      const action = card.querySelector(".update-button");
      check(
        !action.disabled && action.textContent.includes("5.1.0"),
        "installation label",
      );
      action.click();
      check(
        events.filter((event) => event.type === "update_install").length === 1,
        "install intent",
      );
      pet.receive({ t: "settings", settings: { hidden: true } });
      check(state.settings.hidden, "hide pet");
    } finally {
      pet.dispose();
      pet.dispose();
      check(!host.isConnected && !state.running, "dispose");
    }
  }
  return { width: innerWidth, hosts, failures: window.failures };
}

// Connect only to the private child process via its inherited anonymous debugging pipes.
function pipe(child) {
  let next = 0,
    buffer = "";
  const pending = new Map();
  const fail = (err) => {
    for (const req of pending.values()) req.reject(err);
    pending.clear();
  };
  child.on("error", fail);
  child.on("exit", () => fail(new Error("Chrome closed")));
  child.stdio[3].on("error", fail);
  child.stdio[4].on("error", fail);
  child.stdio[4].setEncoding("utf8").on("data", (data) => {
    buffer += data;
    for (let i; (i = buffer.indexOf("\0")) !== -1;) {
      const msg = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      const req = pending.get(msg.id);
      if (!req) continue;
      pending.delete(msg.id);
      if (msg.error) req.reject(new Error(msg.error.message));
      else req.resolve(msg.result);
    }
  });
  return (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      child.stdio[3].write(
        JSON.stringify({ id, method, params, sessionId }) + "\0",
      );
    });
}

async function run(width, { scripts, html, exercise }) {
  const dir = mkdtempSync(join(tmpdir(), "hakimi-offline79-"));
  const file = join(dir, "offline.html");
  writeFileSync(file, html);
  const chrome = spawn(
    browser,
    [
      "--headless=new",
      "--no-first-run",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-gpu",
      "--remote-debugging-pipe",
      "--user-data-dir=" + join(dir, "profile"),
      "about:blank",
    ],
    {
      windowsHide: true,
      stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
    },
  );
  const closed = new Promise((resolve) => chrome.once("close", resolve));
  const send = pipe(chrome);
  const timer = setTimeout(() => chrome.kill(), 45000);
  try {
    const { targetId } = await send("Target.createTarget", {
      url: "about:blank",
    });
    const { sessionId } = await send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    const page = (method, params) => send(method, params, sessionId);
    await page("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      mobile: false,
      deviceScaleFactor: 1,
    });
    // The motion scenarios require animations, even if the CI desktop disables them.
    // Scope the preference to the disposable page, and check reduced mode separately.
    const setMotion = value => page("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
    if (exercise !== exercisePet) await setMotion("no-preference");
    await page("Profiler.enable");
    await page("Profiler.startPreciseCoverage", {
      callCount: true,
      detailed: true,
    });
    const url = pathToFileURL(file).href;
    await page("Page.navigate", { url });
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await page("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (exceptionDetails)
        throw new Error(
          exceptionDetails.exception?.description || exceptionDetails.text,
        );
      return result.value;
    };
    for (let i = 0; i < 100; i++) {
      await wait(100);
      if (
        await evaluate(
          "location.href===" +
            JSON.stringify(url) +
            ' && document.readyState==="complete"',
        )
      )
        break;
    }
    await wait(550);
    const checks = await evaluate("(" + exercise.toString() + ")()");
    assert.equal(checks.width, width);
    assert.deepEqual(
      checks.failures,
      [],
      "script errors or unhandled rejections",
    );
    if (exercise === exercisePet) {
      assert.deepEqual(checks.hosts, ["window", "desktop", "preview", "pane"]);
    } else {
      assert.deepEqual(checks.problems, []);
      assert.equal(checks.passed, 41);
      await setMotion("reduce");
      assert.equal(await evaluate(`(async () => {
        await new Promise(resolve => requestAnimationFrame(resolve));
        return matchMedia("(prefers-reduced-motion: reduce)").matches &&
          new RangeMotion().isBypassed();
      })()`), true, "Reduced motion must disable the range spring");
      assert.deepEqual(await evaluate("window.failures"), []);
      await setMotion("no-preference");
    }
    const coverage = await page("Profiler.takePreciseCoverage");
    const result = coverage.result.filter((script) => scripts.has(script.url));
    assert.ok(scripts.size >= (exercise === exercisePet ? 12 : 100));
    assert.deepEqual(new Set(result.map((script) => script.url)), scripts);
    const functions = result.flatMap((script) => script.functions.slice(1));
    const called = functions.filter((f) => f.ranges[0].count > 0).length;
    const executed = result.filter((s) =>
      s.functions.slice(1).some((f) => f.ranges[0].count > 0),
    ).length;
    assert.ok(
      exercise === exercisePet
        ? called > 50 && executed >= 6
        : called > 100 && executed > 25,
    );
    if (process.argv[2]) {
      mkdirSync(process.argv[2], { recursive: true });
      writeFileSync(
        join(process.argv[2], "coverage-browser79-" + width + ".json"),
        JSON.stringify({ result }),
      );
    }
    console.log(
      JSON.stringify({
        ...checks,
        scripts: scripts.size,
        executed,
        observed: functions.length,
        called,
      }),
    );
  } finally {
    if (chrome.pid && chrome.exitCode === null) {
      try {
        await send("Browser.close");
      } catch (error) {
        if (chrome.exitCode === null) {
          console.warn("Chrome failed to close gracefully", error.message);
          chrome.kill();
        }
      }
    }
    await closed;
    clearTimeout(timer);
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 6,
      retryDelay: 160,
    });
  }
}
for (const width of [390, 1440]) await run(width, { scripts, html, exercise });
await run(1024, petPage());
