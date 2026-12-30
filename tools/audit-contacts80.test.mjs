import assert from "node:assert/strict";
import test from "node:test";
import { createAffectionResolver } from "../.runtime-ts/src/v5/social-affection-resolver.js";
import { getOnebotContacts } from "../.runtime-ts/src/v5/onebot-contacts.js";
import { getEngineModel } from "../.runtime-ts/src/v5/session-catalog.js";
import { handleSheetUpdate } from "../.runtime-ts/src/v5/trpg-characters.js";

test("explicit mentions prioritize exact nickname and visible scope while ids use latest metadata", () => {
  const resolve = createAffectionResolver({ cfg: { ownerQQ: "12345" } });
  const recentMessages = [
    { seq: 1, userId: "12345", sender: "Alice" },
    { seq: 2, userId: "23456", sender: "ALICE" },
    { seq: 3, userId: "34567", sender: "alice" },
    { seq: 4, userId: "12345", sender: "Alice renamed" },
  ];
  const pick = (query) =>
    resolve({ recentMessages }, "qq:group:55555", {
      visibleThroughSeq: 2,
      ...query,
    });
  assert.equal(pick({ target: "Alice" }).userId, "12345");
  assert.equal(pick({ target: "alice" }).userId, "23456");
  assert.equal(pick({ target: "@12345" }).nickname, "Alice renamed");
  assert.equal(pick({ atUserId: "12345" }).nickname, "Alice renamed");
  assert.equal(pick({ replyToMessageId: "2" }).userId, "23456");
  assert.equal(pick({ target: "主人" }).nickname, "Alice renamed");
});

test("QQ and WeChat deduplication keeps the first record per platform and rejects stale requests", async () => {
  const paused = { qq: { groups: true }, wechat: { groups: true } };
  const adapter = (nickname) => ({
    isConnected: true,
    getFriendList: async () => [
      { user_id: "12345", nickname },
      { user_id: "12345", nickname: "ignored" },
    ],
  });
  const replies = [];
  let epoch = 0;
  const input = {
    contactsCacheControls: () => ({ paused, epoch }),
    bot: adapter("qq"),
    cfg: {},
    ctx: {
      memContactsCache: {},
      applyContactsSnapshot() {},
      wechatBot: adapter("wechat"),
      whaleWechatAdapter: {
        isOnline: () => true,
        listFriends: () => [
          { user_id: "12345", nickname: "ignored" },
          { user_id: "45678", nickname: "[微信] owner" },
        ],
      },
    },
    sendJson: (data, status = 200) => replies.push({ ...data, status }),
  };
  await getOnebotContacts(input);
  assert.deepEqual(
    replies[0].friends.map((f) => [f.platform, f.nickname]),
    [
      ["qq", "qq"],
      ["wechat", "[微信] wechat"],
      ["wechat", "[微信] owner"],
    ],
  );
  const stale = getOnebotContacts(input);
  epoch++;
  await stale;
  assert.equal(replies[1].status, 409);
});

test("live external catalog refresh is not cached, duplicate failures log once and recover", async () => {
  const replies = [],
    logs = [];
  let calls = 0;
  const request = {
    isAgyBackend: true,
    url: new URL("http://example.invalid/?refresh=1"),
    cfg: { agy: {} },
    modelCatalogErrorLogged: new Set(),
    log: (item) => logs.push(item),
    collectConnectedChatTargets: async () => [],
    api: {
      backendMode: "gemini-api",
      getExternalApiConfig: () => ({ geminiModel: "demo" }),
      fetchAvailableModels: async ({ force }) => {
        assert.equal(force, true);
        if (++calls < 3) throw Error("offline");
        return { models: [{ id: "new" }], source: "live" };
      },
    },
    sendJson: (result) => replies.push(result),
  };
  for (let i = 0; i < 3; i++) await getEngineModel(request);
  assert.equal(calls, 3);
  assert.equal(logs.length, 1);
  assert.deepEqual(
    replies.map((x) => x.catalogSource),
    ["gemini-api-curated", "gemini-api-curated", "live"],
  );
  assert.deepEqual(replies[2].models, [{ id: "new" }]);
});

test("sheet show and export share one snapshot while respecting different formatting and empty sheets", () => {
  let reads = 0;
  let sheet = { attrs: { hp: 5 }, macros: { roll: "4" } };
  const query = (rest) =>
    handleSheetUpdate({
      rest,
      effWho: "sample",
      store: {
        getSheet() {
          reads++;
          return sheet;
        },
      },
    }).publicReply;
  assert.match(query("SHOW"), /hp:5/);
  assert.match(query("exp"), /\.st hp5 &roll=4/);
  sheet = null;
  assert.match(query(""), /还没有录入/);
  assert.match(query("导出"), /无法导出/);
  assert.equal(reads, 4);
});

import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createTaskDecisions } from "../.runtime-ts/src/v5/remote-runner-decisions.js";
import { inspectExternalBridgeDir } from "../.runtime-ts/src/v5/whale-installations.js";

test("contact snapshots are read afresh, preserving live names and platform scope across edits", async (t) => {
  const stateDir = fs.mkdtempSync(join(tmpdir(), "contacts80-"));
  t.after(() => fs.promises.rm(stateDir, { recursive: true, force: true }));
  const { handleMcpAction } = createTaskDecisions({
    stateDir,
    verifyTaskToken: () => ({}),
    getBot: () => ({
      getFriendList: async () => [{ user_id: 1, nickname: "live" }],
    }),
  });
  const snapshot = join(stateDir, "contacts-cache.json");
  const read = async () =>
    (await handleMcpAction("", { action: "list_contacts" })).contacts
      .map((row) => row.name)
      .sort();
  fs.writeFileSync(
    snapshot,
    JSON.stringify({
      friends: [{ id: 1, name: "old" }],
      groups: [{ id: 1, name: "group" }],
    }),
  );
  fs.writeFileSync(
    join(stateDir, "wechat-id-map.json"),
    JSON.stringify({
      entries: { x: { platform: "wechat", id: 1, name: "wx" } },
    }),
  );
  assert.deepEqual(await read(), ["group", "live", "wx"]);
  fs.writeFileSync(snapshot, "broken");
  assert.deepEqual(await read(), ["live", "wx"]);
});

test("nested Python and bridge paths resolve to the same installation without stale path decisions", (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "whale80-"));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
  const python = join(root, "runtime", "python");
  const bridge = join(root, "bridge");
  fs.mkdirSync(python, { recursive: true });
  fs.mkdirSync(bridge);
  fs.writeFileSync(join(python, "python.exe"), "fixture", { mode: 0o755 });
  for (const file of ["engine.py", "app.py"])
    fs.writeFileSync(join(bridge, file), "");
  assert.equal(inspectExternalBridgeDir(python)?.installRoot, root);
  assert.equal(inspectExternalBridgeDir(bridge)?.installRoot, root);
  fs.unlinkSync(join(bridge, "app.py"));
  assert.equal(inspectExternalBridgeDir(python), null);
});

test("one inspection shares metadata probes but the next observes interpreter changes", (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "whale-inspection-"));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
  const bridge = join(root, "bridge");
  const python = join(root, "python", "python.exe");
  fs.mkdirSync(bridge);
  fs.mkdirSync(join(root, "python"));
  for (const file of ["engine.py", "app.py"]) fs.writeFileSync(join(bridge, file), "");
  fs.writeFileSync(python, "fixture");
  const stat = fs.statSync;
  const exists = fs.existsSync;
  const counts = new Map();
  for (const [method, original] of [["statSync", stat], ["existsSync", exists]]) {
    t.mock.method(fs, method, (file, ...args) => {
      if (file === python || file === join(bridge, "engine.py")) {
        counts.set(file, (counts.get(file) ?? 0) + 1);
      }
      return original(file, ...args);
    });
  }
  assert.equal(inspectExternalBridgeDir(bridge)?.pythonExe, python);
  assert.equal(counts.get(python), 1);
  assert.equal(counts.get(join(bridge, "engine.py")), 1);
  fs.writeFileSync(python, "");
  assert.equal(inspectExternalBridgeDir(bridge), null);
  assert.equal(counts.get(python), 2);
});
