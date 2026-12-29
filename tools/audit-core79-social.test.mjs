import test from "node:test";
import assert from "node:assert/strict";
import { postSocialV2MemoryUpdate } from "../.runtime-ts/src/v5/inspect-memory.js";
import { postSocialV2AffectionAdjust } from "../.runtime-ts/src/v5/proactive-actions.js";
import { createAffectionResolver } from "../.runtime-ts/src/v5/social-affection-resolver.js";
import { createSocialV2MediaRoutes } from "../.runtime-ts/src/routes/social-v2-media.js";
import { createConsoleOpsHubRoutes } from "../.runtime-ts/src/routes/console-ops-hub.js";
import { postSocialV2CodexGenerateImage } from "../.runtime-ts/src/v5/image-generation.js";

const key = "group:12345";
function request(ctx, body, headers = {}) {
  const responses = [];
  return {
    ctx,
    req: { headers, method: "POST" },
    readBody: async () => ({ key, ...body }),
    responses,
    sendJson(data, status = 200) {
      responses.push({ data, status });
    },
  };
}

test("active topic edit trims participants and rejects stale replay without saving twice", async () => {
  const topic = { text: "before" };
  let saves = 0;
  const call = request(
    {
      getSocialV2State: () => ({ activeTopics: [topic] }),
      saveSocialV2State: () => saves++,
      redactKnownTokensOnly: (s) => s,
      formatMemoryV2: (s) => s,
    },
    {
      category: "activeTopic",
      oldContent: "before",
      newContent: "after",
      newExtra: { participants: Array(12).fill(" A ") },
    },
  );
  await postSocialV2MemoryUpdate(call);
  await postSocialV2MemoryUpdate(call);
  assert.equal(topic.text, "after");
  assert.deepEqual(topic.participants, Array(10).fill("A"));
  assert.equal(saves, 1);
  assert.deepEqual(
    call.responses.map((r) => r.status),
    [200, 404],
  );
});

test("explicit nickname favors the visible sender over a late duplicate", async () => {
  const state = {
    recentMessages: [
      { userId: "11111", sender: "Alex", seq: 1 },
      { userId: "22222", sender: "Alex", seq: 2 },
    ],
  };
  const writes = [];
  const ctx = {
    currentMode: "reserved2",
    agentTokenOk: () => true,
    v2SessionAllowed: () => true,
    getSocialV2State: () => state,
    readThroughSeqV2: () => 1,
    sqliteMemory: {
      applyAffectionDelta: (input) => {
        writes.push(input);
        return { ok: true, appliedDelta: input.delta };
      },
    },
  };
  const call = request(
    ctx,
    { target: "@alex", delta: 2 },
    { "x-agent-token": "fixture" },
  );
  await postSocialV2AffectionAdjust({
    ...call,
    resolveAffectionTargetFromSession: createAffectionResolver(ctx),
  });
  assert.deepEqual(
    writes.map((w) => [w.groupId, w.userId, w.delta]),
    [["12345", "11111", 2]],
  );
  assert.equal(call.responses[0].data.appliedDelta, 2);
});

test("sticker refresh returns the cached snapshot and reports a failed synchronization", async () => {
  const calls = [];
  const ctx = {
    cfg: {},
    stickerEnabled: () => true,
    syncStickerLibrary: async (force) => {
      calls.push(force);
      if (force) throw Error("fixture sync failed");
      return { entries: [], fromCache: true, syncedAt: 42 };
    },
  };
  const route = createSocialV2MediaRoutes(ctx);
  const responses = [];
  for (const refresh of [false, true]) {
    const call = request(ctx, { refresh });
    await route(
      call.req,
      {},
      new URL("http://fixture.invalid/api/socialV2/sticker-list"),
      call,
    );
    responses.push(...call.responses);
  }
  assert.deepEqual(calls, [false, true]);
  assert.equal(responses[0].data.fromCache, true);
  assert.equal(responses[0].data.syncedAt, 42);
  assert.equal(responses[1].status, 500);
  assert.match(responses[1].data.error, /fixture sync failed/);
});

test("active turn listing preserves separate remote work and ignores orphaned sessions", async () => {
  const ctx = {
    state: { sessions: { [key]: "s" } },
    v2TurnStartAt: new Map([
      ["s", Date.now()],
      ["orphan", Date.now()],
    ]),
    pendingFactCheckByKey: new Set([key]),
    remoteTaskRunner: {
      listActive: () => [{ sessionKey: key, title: "remote" }],
    },
  };
  const call = request(ctx, {});
  await createConsoleOpsHubRoutes(ctx)(
    { method: "GET", headers: {} },
    {},
    new URL("http://fixture.invalid/api/ops/active-turns-and-quotas"),
    call,
  );
  assert.deepEqual(
    call.responses[0].data.activeTurns.map((a) => [a.key, a.taskType]).sort(),
    [
      [key, "fact_check"],
      [key, "remote_task"],
    ],
  );
});

test("explicit studio tags survive disabled auto matching and lookup failure rolls back reservation", async () => {
  let matched;
  const releases = [];
  const ctx = {
    cfg: {},
    log: () => {},
    currentMode: "reserved2",
    agentTokenOk: () => true,
    v2SessionAllowed: () => true,
    v2ToolEnabled: () => true,
    modeAllowed: () => true,
    shouldBlockSilentReply: () => false,
    refImageStore: {
      imagegenGuard: {
        reserve: () => ({ allowed: true, reservation: "slot" }),
        rollback: (r) => releases.push(r),
      },
      getStudioConfig: () => ({}),
      matchByText: (_, options) => {
        matched = options;
        throw Error("fixture lookup stopped");
      },
    },
  };
  const call = request(
    ctx,
    {
      key: "private:12345",
      prompt: "fixture",
      referenceTagIds: [" tag "],
      disableAutoRef: true,
    },
    { "x-agent-token": "fixture" },
  );
  await postSocialV2CodexGenerateImage(call);
  assert.match(call.responses[0].data.error, /fixture lookup stopped/);
  assert.equal(call.responses[0].status, 500);
  assert.deepEqual(matched.explicitIds, ["tag"]);
  assert.deepEqual(releases, ["slot"]);
});
