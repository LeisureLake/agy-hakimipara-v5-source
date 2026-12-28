import { EventEmitter } from 'node:events';
import type { Fields, ApiOptions, RequestError } from './onebot-wire.js';
import { normalizeMessage } from './onebot-messages.js';
export abstract class OneBotActions extends EventEmitter {
  declare _inputStatusUnsupported?: boolean;
  abstract call(action: string, params?: Fields, options?: ApiOptions): Promise<unknown>;
  raw(action: string, params: Fields = {}, options: ApiOptions = {}) {
    return this.call(action, params, options);
  }

  // ── 常用类型化方法封装 ─────────────────────────────────────────────────────

  getLoginInfo(options?: ApiOptions) {
    return this.call('get_login_info', {}, options);
  }

  getStatus(options?: ApiOptions) {
    return this.call('get_status', {}, options);
  }

  getVersionInfo(options?: ApiOptions) {
    return this.call('get_version_info', {}, options);
  }

  async setInputStatus(userId: unknown, eventType = 1, options: ApiOptions = {}) {
    if (this._inputStatusUnsupported) return null;
    const uid = String(userId ?? '').trim();
    if (!uid || !/^\d+$/.test(uid)) return null;
    try {
      return await this.call(
        'set_input_status',
        {
          user_id: uid,
          event_type: Number(eventType) || 1,
        },
        { timeoutMs: 800, ...options },
      );
    } catch (err) {
      const msg = String((err as RequestError)?.message ?? err ?? '');
      const rc = Number((err as RequestError)?.retcode);
      if (
        [1404, 10002, 10004, 404].includes(rc) ||
        /10002|1404|404|unsupported|not[_\s-]*found|不支持|未知动作/i.test(msg)
      ) {
        this._inputStatusUnsupported = true;
      }
      return null;
    }
  }

  sendPrivateMessage(userId: unknown, message: unknown, options: ApiOptions = {}) {
    return this.call(
      'send_private_msg',
      {
        user_id: Number.isFinite(Number(userId)) ? Number(userId) : userId,
        message: normalizeMessage(message),
        ...(options.autoEscape !== undefined ? { auto_escape: options.autoEscape } : {}),
      },
      options,
    );
  }

  sendGroupMessage(groupId: unknown, message: unknown, options: ApiOptions = {}) {
    return this.call(
      'send_group_msg',
      {
        group_id: Number.isFinite(Number(groupId)) ? Number(groupId) : groupId,
        message: normalizeMessage(message),
        ...(options.autoEscape !== undefined ? { auto_escape: options.autoEscape } : {}),
      },
      options,
    );
  }

  getMessage(messageId: unknown, options?: ApiOptions) {
    const strId = String(messageId ?? '').trim();
    const normId = /^-?\d+$/.test(strId) && Number.isSafeInteger(Number(strId)) ? Number(strId) : messageId;
    return this.call('get_msg', { message_id: normId }, options);
  }

  getFriendList(options?: ApiOptions) {
    return this.call('get_friend_list', {}, options);
  }

  getGroupList(options?: ApiOptions) {
    return this.call('get_group_list', { ...(options?.noCache ? { no_cache: true } : {}) }, options);
  }

  getGroupMemberList(groupId: unknown, options?: ApiOptions) {
    return this.call(
      'get_group_member_list',
      {
        group_id: Number.isFinite(Number(groupId)) ? Number(groupId) : groupId,
        ...(options?.noCache ? { no_cache: true } : {}),
      },
      options,
    );
  }

  getGroupMemberInfo(groupId: unknown, userId: unknown, options?: ApiOptions) {
    return this.call(
      'get_group_member_info',
      {
        group_id: Number.isFinite(Number(groupId)) ? Number(groupId) : groupId,
        user_id: Number.isFinite(Number(userId)) ? Number(userId) : userId,
        ...(options?.noCache ? { no_cache: true } : {}),
      },
      options,
    );
  }

  getImage(params: Fields, options?: ApiOptions) {
    return this.call('get_image', params, options);
  }

  fetchFaceEntity(faceId: unknown, options: ApiOptions = {}) {
    return this.call('fetch_face_entity', { face_id: faceId, refresh: options.refresh ?? false }, options);
  }

  /** 对指定消息贴/取消表情回应（NapCat / LLOneBot 扩展接口）。 */
  setMsgEmojiLike(messageId: unknown, emojiId: unknown, set = true, options: ApiOptions = {}) {
    const strId = String(messageId ?? '').trim();
    const normId = /^-?\d+$/.test(strId) && Number.isSafeInteger(Number(strId)) ? Number(strId) : strId;
    return this.call(
      'set_msg_emoji_like',
      {
        message_id: normId,
        emoji_id: String(emojiId ?? '').trim(),
        set: Boolean(set),
      },
      options,
    );
  }

  /** 撤回指定消息（OneBot v11 标准接口）。 */
  deleteMsg(messageId: unknown, options: ApiOptions = {}) {
    const strId = String(messageId ?? '').trim();
    const normId = /^-?\d+$/.test(strId) && Number.isSafeInteger(Number(strId)) ? Number(strId) : strId;
    return this.call('delete_msg', { message_id: normId }, options);
  }

  /** 处理加群请求／邀群请求（OneBot v11 标准接口）。 */
  setGroupAddRequest(flag: unknown, subType = 'add', approve = true, reason = '', options: ApiOptions = {}) {
    const payload: Fields = {
      flag: String(flag ?? '').trim(),
      sub_type: String(subType || 'add').trim(),
      approve: Boolean(approve),
    };
    const cleanReason = String(reason ?? '')
      .trim()
      .slice(0, 120);
    if (!payload.approve && cleanReason) payload.reason = cleanReason;
    return this.call('set_group_add_request', payload, options);
  }

  /** 处理加好友请求（OneBot v11 标准接口）。 */
  setFriendAddRequest(flag: unknown, approve = true, remark = '', options: ApiOptions = {}) {
    const payload: Fields = {
      flag: String(flag ?? '').trim(),
      approve: Boolean(approve),
    };
    const cleanRemark = String(remark ?? '')
      .trim()
      .slice(0, 64);
    if (payload.approve && cleanRemark) payload.remark = cleanRemark;
    return this.call('set_friend_add_request', payload, options);
  }

  /** 拉取群系统消息（离线加群/邀群申请对账）。 */
  getGroupSystemMsg(options: ApiOptions = {}) {
    return this.call('get_group_system_msg', {}, options);
  }

  /** 单人禁言 / 解禁（durationSec=0 为解禁）。 */
  setGroupBan(groupId: unknown, userId: unknown, durationSec = 600, options: ApiOptions = {}) {
    return this.call(
      'set_group_ban',
      {
        group_id: Number(groupId),
        user_id: Number(userId),
        duration: Math.max(0, Math.min(30 * 86400, Math.round(Number(durationSec) || 0))),
      },
      options,
    );
  }

  /** 群组踢人。 */
  setGroupKick(groupId: unknown, userId: unknown, rejectAddRequest = false, options: ApiOptions = {}) {
    return this.call(
      'set_group_kick',
      {
        group_id: Number(groupId),
        user_id: Number(userId),
        reject_add_request: Boolean(rejectAddRequest),
      },
      options,
    );
  }

  /** 设置群名片（card 为空串表示取消群名片）。 */
  setGroupCard(groupId: unknown, userId: unknown, card = '', options: ApiOptions = {}) {
    return this.call(
      'set_group_card',
      {
        group_id: Number(groupId),
        user_id: Number(userId),
        card: String(card ?? '')
          .trim()
          .slice(0, 60),
      },
      options,
    );
  }
}
