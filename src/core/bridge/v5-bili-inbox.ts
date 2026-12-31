import type { PollConfig } from '../bili-client.js';
import { findBiliMemberBindingByMid } from '../bili/helpers-and-wbi.js';
import { sanitizeUntrustedText } from '../qq-model-view.js';

export interface Target {
  bvid: string;
  oid: string;
  type: number;
  root: string;
  parent: string;
  allowTopLevel: boolean;
  createdAt: number;
}
export interface Dm {
  talkerMid: string;
  timeText?: string;
  text: string;
  localImagePath?: string;
  imageUrl?: string;
}
export interface Mention {
  mid: string;
  uname?: string;
  kind: string;
  content: string;
  targetTitle?: string;
  bvid: string;
  oid: string;
  businessId?: number;
  root?: string;
  parent: string;
}

interface Inbox {
  current(): boolean;
  recordBiliCommentTarget(sessionKey: string, target: Partial<Target>): void;
  dispatchBiliWakePrompt(key: string, prompt: string, options?: { incomingDmMid?: string }): Promise<unknown>;
  appendActivity(text: string): void;
  log(...args: string[]): void;
}

function groupDmBySender(dms: Dm[]) {
  const byMid = new Map<string, Dm[]>();
  for (const dm of dms) {
    const list = byMid.get(dm.talkerMid) || [];
    list.push(dm);
    byMid.set(dm.talkerMid, list);
  }
  return byMid;
}

async function deliverDms(
  bCfg: PollConfig, dms: Dm[], { current, log, appendActivity, dispatchBiliWakePrompt }: Inbox,
) {
  for (const [mid, list] of groupDmBySender(dms)) {
    if (!current()) return;
    const isOwner = Boolean(bCfg.ownerMid && mid === bCfg.ownerMid);
    const boundMember = !isOwner ? findBiliMemberBindingByMid(bCfg, mid) : null;
    const speakerLabel = isOwner
      ? `${bCfg.ownerName || '主人'} (UID:${mid})`
      : boundMember
        ? `B站白名单好友·${boundMember.platform === 'wechat' ? '微信' : 'QQ'}群「${boundMember.groupName || boundMember.groupId}」群友「${boundMember.nickname || boundMember.userId}」(UID:${mid})`
        : `B站白名单好友 (UID:${mid})`;
    const msgLines = list
      .map(
        (m) =>
          `[${m.timeText || '刚刚'}] ${speakerLabel}：${sanitizeUntrustedText(m.text)}${m.localImagePath ? ` (图片：read_file(Path=${JSON.stringify(m.localImagePath)}))` : m.imageUrl ? ` (图片未缓存)` : ''}`,
      )
      .join('\n');
    log(`[bili] 收到来自 UID:${mid} 的 ${list.length} 条新 B 站私信，正在唤醒哈基米响应`);
    appendActivity(
      `B站私信 收到 UID:${mid} (${list.length} 条)：${list[list.length - 1]!.text.slice(0, 60)}`,
    );

    const prompt = [
      '【B站私信新消息通知】',
      `发送方：${speakerLabel}`,
      msgLines,
      '说明：这是来自 Bilibili 私信的真实消息（非 QQ 群聊）。' +
        (bCfg.allowSendDm
          ? `请结合你的人格设定自然回应，直接调用工具 \`bili_send_dm\`（参数 \`toMid="${mid}"\`，可选附带 \`stickerId\` 发送表情包）将回复发回对方 B 站私信；如果对方发了 BV 视频号或分享卡片，你可以先调 \`bili_read_video\` 读懂视频内容与热评再聊！你的纯文本输出不会自动发出，务必通过 \`bili_send_dm\` 发送。`
          : '当前控制台已关闭私信发送开关，请仅阅读理解，不要尝试发送。'),
    ].join('\n\n');
    // Only a real inbound DM batch may authorize an external reply.
    await dispatchBiliWakePrompt(`bili-dm:${mid}`, prompt, {
      ...(bCfg.allowSendDm ? { incomingDmMid: mid } : {}),
    });
  }
}

function identifyCommenter(bCfg: PollConfig, item: Mention) {
  const isOwner = Boolean(bCfg.ownerMid && item.mid === bCfg.ownerMid);
  const boundCommenter = !isOwner ? findBiliMemberBindingByMid(bCfg, item.mid) : null;
  const boundTag = boundCommenter
    ? `（已绑定${boundCommenter.platform === 'wechat' ? '微信' : 'QQ'}群「${boundCommenter.groupName || boundCommenter.groupId}」群友「${boundCommenter.nickname || boundCommenter.userId}」）`
    : '';
  const who = `${sanitizeUntrustedText(item.uname || '用户')}${isOwner ? `（${bCfg.ownerName || '主人'}）` : boundTag} (UID:${item.mid})`;
  return { who, isOwner };
}

async function deliverMentions(
  bCfg: PollConfig, mentions: Mention[], { current, log, appendActivity, recordBiliCommentTarget, dispatchBiliWakePrompt }: Inbox,
) {
  for (const item of mentions) {
    if (!current()) return;
    const { who, isOwner } = identifyCommenter(bCfg, item);
    const type = item.businessId || 1;
    const root = item.root || item.parent;
    log(`[bili] 收到 B 站收件箱(${item.kind}) 来自 ${item.mid}: ${item.content.slice(0, 50)}`);
    appendActivity(`B站通知(${item.kind}) UID:${item.mid}：${item.content.slice(0, 60)}`);

    const prompt = [
      `【B站评论区 ${item.kind === 'at' ? '@提及' : '回复'} 通知】`,
      `来自：${who}`,
      `关联稿件/标题：${sanitizeUntrustedText(item.targetTitle || item.bvid || item.oid)}`,
      `内容：${sanitizeUntrustedText(item.content)}`,
      `定位参数：bvid="${item.bvid}" oid="${item.oid}" type=${type} root="${root}" parent="${item.parent}"`,
      bCfg.allowPublicComment
        ? '说明：控制台已开启公开评论回复权限。若值得回应，可先调用 `bili_read_video` 了解视频背景，再调用 `bili_reply_comment` 回复该楼层；若无需回复可直接结束回合。'
        : bCfg.allowSendDm && isOwner
          ? `说明：控制台当前未开启公开评论写入，但发送者是主人，你可以通过 \`bili_send_dm(toMid="${item.mid}")\` 私信回应主人。`
          : '说明：控制台当前关闭了公开评论回复权限，请只读了解，无需调用写操作。',
    ].join('\n');
    const inboxKey = `bili-inbox:${item.mid}`;
    recordBiliCommentTarget(inboxKey, {
      bvid: item.bvid,
      oid: item.oid,
      type,
      root,
      parent: item.parent,
      allowTopLevel: false,
    });
    await dispatchBiliWakePrompt(inboxKey, prompt);
  }
}

export async function deliverBiliInbox(cfg: PollConfig, dms: Dm[], mentions: Mention[], inbox: Inbox) {
  if (dms.length) await deliverDms(cfg, dms, inbox);
  if (mentions.length) await deliverMentions(cfg, mentions, inbox);
}
