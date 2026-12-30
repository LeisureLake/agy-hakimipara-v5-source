import { test } from "node:test";
import assert from "node:assert/strict";
import { createBiliInbox } from "../.runtime-ts/src/v5/bili-inbox.js";
import { createListening } from "../.runtime-ts/src/v5/music-listen.js";
import { createListeningRoom } from "../.runtime-ts/src/v5/ncm-room.js";
import { registerVideoReader } from "../.runtime-ts/src/onebot-mcp/extended-agent-tools.js";

test("Bili inbox combines replies and mentions by timestamp before trimming, preserving comment roots", async () => {
  const paths = [];
  const service = createBiliInbox({
    loadStoredCred: () => ({}),
    async apiGetJson(url) {
      const reply = url.includes("/reply?");
      paths.push(reply ? "reply" : "at");
      return {
        code: 0,
        data: {
          items: [
            {
              id: reply ? 1 : 2,
              reply_time: reply ? 20 : 30,
              user: { mid: 9 },
              item: {
                uri: "https://example.invalid/?comment_root_id=99",
                source_content: " a ".repeat(300),
                root_id: 0,
              },
            },
          ],
        },
      };
    },
  });
  const result = await service.getInbox({ limit: 1 });
  assert.deepEqual(paths, ["reply", "at"]);
  assert.equal(result.count, 1);
  const [latest] = result.items;
  assert.equal(latest.kind, "at");
  assert.equal(latest.root, "99");
  assert.equal(latest.content.length, 400);
  assert.equal((await service.getInbox({ kind: "reply" })).items[0].root, "0");
  await assert.rejects(
    createBiliInbox({ loadStoredCred: () => null }).getInbox(),
    /尚未连接/,
  );
});

test("music metadata rejects session keys and empty results without invoking any media backend", async () => {
  const calls = [];
  const listen = createListening({
    extractMusicTargetFromInput: (target) =>
      target ? { kind: "search", query: target } : { kind: "empty" },
    searchMusic: async (query, opts) => {
      calls.push([query, opts]);
      return { items: [] };
    },
  });
  await assert.rejects(listen("qq:private:1234"), /会话 key/);
  await assert.rejects(listen(""), /请传入/);
  await assert.rejects(
    listen(" no-such-fixture ", { preferPlatform: "qq" }),
    /未搜索到/,
  );
  assert.deepEqual(calls, [["no-such-fixture", { platform: "qq", limit: 4 }]]);
});

test("room heartbeat pauses on owner loss and releases its interval on closed-room response", async (t) => {
  const state = {
    cookie: true,
    room: { roomId: "fixture", active: true, playing: true },
  };
  let saved = 0,
    ended = false;
  const room = createListeningRoom(
    {
      cfg: () => ({}),
      state,
      saveState: () => saved++,
      pushLog: () => {},
      async weapiPost(path) {
        assert.match(path, /status\/get$/);
        return {
          data: { data: { inRoom: !ended, roomInfo: { roomUsers: [{}] } } },
        };
      },
    },
    {},
  );
  t.after(() => room.stopRoomHeartbeat());
  room.startRoomHeartbeat();
  await new Promise(setImmediate);
  assert.equal(state.room.active, true);
  assert.equal(state.room.playing, false);
  assert.ok(state.room.soloEmptySince);
  ended = true;
  room.startRoomHeartbeat();
  await new Promise(setImmediate);
  assert.equal(state.room.active, false);
  assert.equal(saved, 2);
});

test("video notes do not request stream and forced preview passes mode into the fake adapter", async () => {
  let reader;
  const calls = [];
  registerVideoReader({
    server: {
      tool(name, ...args) {
        assert.equal(name, "qq_get_message_video");
        reader = args.at(-1);
      },
    },
    agentApi: async (path, options) => {
      calls.push({ path, options });
      return { videoKey: "v0", videos: [], note: "empty fixture" };
    },
  });
  const base = { key: "group:1234", messageId: 99 };
  const saved = await reader({
    ...base,
    saveNote: " example ",
    videoKey: "v0",
  });
  assert.match(saved.content[0].text, /v0/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/api/images/video-note");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    key: base.key,
    messageId: "99",
    videoKey: "v0",
    note: "example",
  });
  const preview = await reader({ ...base, mode: "grid", forceRewatch: true });
  const params = new URL(calls[1].path, "http://localhost").searchParams;
  assert.equal(params.get("mode"), "grid");
  assert.equal(params.get("forceRewatch"), "1");
  assert.match(preview.content[0].text, /empty fixture/);
});
