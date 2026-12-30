import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleConsoleDoctorRoutes } from "../.runtime-ts/src/bridge/console-shell.js";
import { serveStatus } from "../.runtime-ts/src/bridge/v5-console-pages.js";
import { createChannelRuntime } from "../.runtime-ts/src/bridge/v5-companion-generic.js";
import { createProactiveTimer } from "../.runtime-ts/src/bridge/v5-scheduler-proactive.js";
import { createSocialV1Engine } from "../.runtime-ts/src/bridge/social-v1-engine.js";
import { createDouyinSources } from "../.runtime-ts/src/bridge/v5-companion-sources.js";

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "core79-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

test("agent status is minimal and doctor fix refuses the request before reading any body", async () => {
  const req = { method: "POST", headers: { "x-agent-call": "1" } };
  const replies = [];
  const sendJson = (data, status = 200) => replies.push([status, data]);
  await serveStatus(
    {
      req,
      sendJson,
      readRoleState: () => ({ role: "fixture" }),
      getDshReady: () => true,
      getIsAgyBackend: () => true,
      getApi: () => ({}),
      socialV2: { paused: false },
    },
    {},
    "reserved2",
  );
  assert.deepEqual(replies.shift(), [
    200,
    {
      role: "fixture",
      mode: "reserved2",
      roleMode: "active",
      dshReady: true,
      socialV2Paused: false,
    },
  ]);
  assert.equal(
    await handleConsoleDoctorRoutes(
      req,
      { pathname: "/api/doctor/fix" },
      { readBody: () => assert.fail("unnecessary body read"), sendJson },
    ),
    true,
  );
  assert.equal(replies[0][0], 403);
  assert.equal(replies[0][1].ok, false);
});

test("queued channel work serializes per session and frees the lock after each failure", async (t) => {
  const cfg = {};
  const locks = new Map();
  const calls = [];
  const gate = Promise.withResolvers();
  const api = {
    sessions: {
      async create({ sessionId }) {
        calls.push(sessionId);
        if (calls.length === 1) await gate.promise;
        throw Error("fixture offline");
      },
    },
  };
  const channel = createChannelRuntime(
    {
      STATE_DIR: scratch(t),
      getCfg: () => cfg,
      log: () => {},
      getApi: () => api,
      getDshReady: () => true,
      getIsAgyBackend: () => false,
      genericChannelLocks: locks,
      learnerSessions: new Set(),
    },
    cfg,
    () => null,
  );
  const submit = (sessionKey) =>
    channel.handleGenericChannelMessage({ sessionKey }, {});
  const results = Promise.all([submit("a"), submit("a"), submit("b")]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["a", "b"]);
  assert.deepEqual([...locks.keys()], ["a"]);
  gate.resolve();
  assert.deepEqual(
    (await results).map((r) => r.status),
    [500, 500, 500],
  );
  assert.deepEqual(calls, ["a", "b", "a"]);
  assert.equal(locks.size, 0);
});

test("proactive timer rechecks group selection at expiry and drops a removed target", (t) => {
  const cfg = {
    proactiveGroupIds: ["12345"],
    socialV2: { proactive: { enabled: true } },
  };
  const state = {};
  const callbacks = [];
  t.mock.method(globalThis, "setTimeout", (callback) =>
    callbacks.push(callback),
  );
  const timer = createProactiveTimer(
    {
      cfg,
      log: () => {},
      socialV2: {},
      getCurrentMode: () => "reserved2",
      resolveSessionWakeOverrideV2: () => null,
      isSessionAllowedInCurrentMode: () => true,
      getSocialV2State: () => state,
      sendWakePromptV2: () => assert.fail("removed target"),
    },
    {},
  );
  timer.scheduleProactiveCheckV2("qq:group:12345");
  timer.scheduleProactiveCheckV2("qq:group:12345");
  assert.equal(callbacks.length, 1);
  cfg.proactiveGroupIds = [];
  callbacks.shift()();
  assert.equal(state.proactiveTimer, null);
  assert.equal(callbacks.length, 0);
});

test("legacy social loop releases only expired exits and obeys mode changes", () => {
  let mode = "chat";
  const expired = { phase: "exiting", activeExitAt: 1, activeDeadlineAt: 5 };
  const current = { phase: "exiting", activeExitAt: Date.now() };
  const social = {
    states: new Map([
      ["a", expired],
      ["b", current],
    ]),
    recentMessages: new Map(),
    exitingSessions: new Set(["s1", "s2"]),
  };
  const engine = createSocialV1Engine({
    cfg: {},
    getCurrentMode: () => mode,
    social,
    state: { sessions: { a: "s1", b: "s2" } },
  });
  engine.socialLoopTick();
  assert.equal(expired.phase, "exiting");
  mode = "reserved";
  engine.socialLoopTick();
  assert.deepEqual(expired, {
    phase: "idle",
    activeExitAt: 0,
    activeDeadlineAt: 0,
  });
  assert.deepEqual([...social.exitingSessions], ["s2"]);
  assert.equal(current.phase, "exiting");
});

test("incoming chat skips repeated fingerprints and respects silent replies", async (t) => {
  const cfg = {
    douyin: { enabled: true, allowAutoReply: true, allowedFriends: ["Alex"] },
  };
  const prompts = [];
  const semantic = {
    chatJson: async (input) => {
      prompts.push(input);
      return { reply: "[SILENT]" };
    },
  };
  const { douyinCdp, douyinWatch } = createDouyinSources(
    {
      STATE_DIR: scratch(t),
      getCfg: () => cfg,
      getSocialV2: () => ({ paused: false }),
      getSemanticAux: () => semantic,
      readRoleState: () => ({ role: "fixture" }),
      currentRoleHintV2: () => "role",
      hasKnownTokenFragment: () => false,
      log: () => {},
      appendActivity: () => {},
    },
    cfg,
    {},
  );
  douyinCdp.readUnreadDirectMessages = async () => ({
    items: [
      {
        fingerprint: "f",
        recipientName: "Alex",
        latestMessage: "fixture message",
      },
      { fingerprint: "g", recipientName: "Other", latestMessage: "ignored" },
    ],
  });
  const sent = [];
  douyinWatch.replyDirectMessage = async (input) => {
    sent.push(input);
    return { ok: true };
  };
  const first = await douyinWatch.pollChatOnce({ force: true });
  const next = await douyinWatch.pollChatOnce({ force: true });
  assert.equal(first.handled, 1, JSON.stringify(first));
  assert.equal(next.handled, 0);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0].userPrompt, /fixture message/);
  assert.deepEqual(sent, []);
});
