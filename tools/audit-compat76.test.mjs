import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { normalizeSmartChimeConfig } from '../.runtime-ts/src/group-enhancements.js';
import { resolveGroupPokeTargetUid } from '../.runtime-ts/src/onebot-client.js';
import * as cards from '../.runtime-ts/src/qq-card-parser.js';

async function original(file, oid) {
  const url = new URL('../compat/src/' + file + '.js', import.meta.url);
  const buf = readFileSync(url);
  assert.equal(createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex'), oid);
  return import(url);
}
const group = await original('group-enhancements', '11e1b245f70e7a406f7a27164520356f6147a4f9');
const onebot = await original('onebot-client', '351d3a2dba1ab1e8fc492eacb728d18965493bea');
const old = await original('qq-card-parser', '70af1222542b63208115162db19ec893928ca5a2');

test('all smart chime fields preserve null inheritance, malformed input and boundary clamping', () => {
  for (const key of Object.keys(group.normalizeSmartChimeConfig({}))) {
    for (const value of [undefined, null, NaN, Infinity, -1, 0, 0.23656, 1, '45.8', 999999, false, '', 'bad', []]) {
      for (const base of [undefined, { [key]: 0.456 }, { [key]: false }]) {
        if (key === 'asrEndpoint' || key === 'asrModel') base && (base[key] = 'prior');
        const raw = { [key]: value };
        assert.deepEqual(normalizeSmartChimeConfig(raw, base), group.normalizeSmartChimeConfig(raw, base), key);
      }
    }
  }
});

test('JSON URL aliases keep priority and malformed earlier fields cannot shadow valid links', () => {
  for (const section of ['news', 'detail_1', 'music', 'detail', 'video', 'trimmed']) {
    for (const key of ['qqdocurl','jumpUrl','jump_url','url','targetUrl','docurl','web_url','share_url']) {
      for (const audio of ['musicUrl','audio','playUrl','src']) {
        const detail = { title: '标题', desc: '标题', tag: '来源', qqdocurl: 'missing',
          [key]: 'https://example.org/p', [audio]: 'https://example.org/a' };
        const input = { data: JSON.stringify({ meta: { [section]: detail }, prompt: '[分享] test' }) };
        assert.deepEqual(cards.parseQqJsonCard(input), old.parseQqJsonCard(input));
      }
    }
  }
});

test('XML and JSON keep their own recognition rules while sharing output formatting', () => {
  for (const id of ['abc', '', 'bad id', '123']) {
    for (const title of ['', '群聊', '标题', '&amp;']) {
      const detail = { source: title, summary: title, resid: id, news: [{ text: '甲' }, { text: '乙' }] };
      const json = JSON.stringify({ app: 'com.tencent.multimsg', meta: { detail } });
      assert.deepEqual(cards.parseQqJsonCard(json), old.parseQqJsonCard(json));
      for (const attrs of ['serviceID="35" m_resid="' + id + '"', 'serviceID="2"', 'url="https://example.org/p"', '']) {
        const xml = '<msg ' + attrs + '><title>' + title + '</title><title>乙</title><summary>' + title + '</summary></msg>';
        assert.deepEqual(cards.parseQqXmlCard(xml), old.parseQqXmlCard(xml));
      }
    }
  }
});

test('history uses newest exact name first and deduplicates partial matches by user', async () => {
  const users = ['Alpha','alpha','Alphabet','Alpha','主人','ab',' A ', '管理员', 'Alice', 'Beta'];
  for (let i = 0; i < users.length; i++) {
    const rows = users.map((sender,j) => ({ sender: users[(i+j)%users.length], userId: String(11+j%5), isSelf:j===i }));
    rows.push({ kind:'poke', poke:{targetIsSelf:true}, userId:'16', sender:'Bot' });
    const state = { unread: rows.slice(0,i), recentMessages:rows.slice(i) };
    for (const name of ['@Alpha', 'Alph', 'ALPHA', 'alpha', 'Al', 'Beta', '主人', '管理员', 'auto', '', 'Botbot', 'a']) {
      const options = { ownerQq:'123' };
      assert.deepEqual(await resolveGroupPokeTargetUid(state, name, options),
        await onebot.resolveGroupPokeTargetUid(state, name, options));
    }
  }
});

test('member lists preserve source order, alias precedence and ambiguity across adapter shapes', async () => {
  const members = [{user_id:'xx',card:'bob'}, {user_id:11,card:'BOB',nickname:'BO'},
    {user_id:12,card:'',nickname:'bob'}, {user_id:13,card:'alan',nickname:'Alias'}];
  for (const raw of [members, {data: members}, [...members,members.at(-1)], null]) {
    for (const targetBot of [{ getGroupMemberList: async () => raw }, { request: async () => ({data:raw}) }]) {
      for (const name of ['Bo', 'boB', 'bob', 'Ala', 'Alias', 'al', 'A', 'abc']) {
        const options = { groupId:'11', targetBot };
        assert.deepEqual(await resolveGroupPokeTargetUid({}, name, options),
          await onebot.resolveGroupPokeTargetUid({}, name, options));
      }
    }
  }
});

test('music aliases preserve provider-specific links, song IDs and duplicate summaries', () => {
  for (const type of ['', 'qq', '163', 'netease', 'unknown']) {
    for (const id of ['abc', '1234', '@invalid', 'aBCdef']) {
      for (const url of ['', 'https://example.org/audio']) {
        const data = { type, id, url, audio: 'https://example.org/audio', title: '测试', desc: '测试' };
        assert.deepEqual(cards.parseQqMusicSegment(data), old.parseQqMusicSegment(data));
      }
    }
  }
});
