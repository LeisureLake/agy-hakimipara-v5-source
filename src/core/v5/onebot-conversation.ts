import type { Output, Fields, ReadContext } from '../onebot-mcp/contracts.js';

type GroupAccess = Pick<
  ReadContext,
  'serializeModelData' | 'legacyReadToolAllowed' | 'getAccess' | 'onebot' | 'isAllowed'
>;
type ConversationService = Pick<ReadContext, 'agentApi' | 'serializeModelData'>;
type MessageService = Pick<ReadContext, 'agentApi' | 'serializeModelData' | 'unquoteJsonString'>;

export async function qqListGroups({
  serializeModelData,
  legacyReadToolAllowed,
  getAccess,
  onebot,
  isAllowed,
}: GroupAccess): Promise<Output> {
  // 旧只读工具没有 agent token：只允许在封闭 agent（管理员私聊）里使用。
  // 判定失败一律拒绝（fail-closed），不依赖「看到某个模式才拒绝」的黑名单写法。
  try {
    if (!(await legacyReadToolAllowed())) {
      return {
        content: [
          {
            type: 'text',
            text: '旧只读工具仅在封闭 agent（管理员私聊）模式可用；其它模式请使用带会话令牌的 v2 读工具',
          },
        ],
        isError: true,
      };
    }
  } catch (error) {
    return {
      content: [{ type: 'text', text: `无法确认当前模式，拒绝执行：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
  try {
    const a = getAccess();
    const data = (await onebot('get_group_list')) as Fields[] | { data?: Fields[] };
    const list = (Array.isArray(data) ? data : (data?.data ?? []))
      .filter((g) =>
        isAllowed(
          a.allowGroups,
          a.denyGroups,
          g.group_id,
          a.allowAllWhenEmpty,
          a.groupAccessMode || a.accessMode,
        ),
      )
      .map((g) => ({ group_id: g.group_id, group_name: g.group_name }));
    return { content: [{ type: 'text', text: serializeModelData(list) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `查询失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqGetGroupMembers(
  { key, token, limit }: { key: string } & { token?: string | undefined; limit?: number | undefined },
  { agentApi, serializeModelData }: ConversationService,
): Promise<Output> {
  try {
    const q = new URLSearchParams({ key });
    if (limit != null) q.set('limit', String(limit));
    // token 可选：closed-agent（管理员私聊）里代理没有会话令牌，走的是操作者路径；
    // 桥接那边的白名单/模式判定对**这条**请求同样生效（不依赖 header 是否存在）。
    const data = await agentApi(
      `/api/socialV2/group-members?${q.toString()}`,
      token ? { headers: { 'x-agent-token': token } } : {},
    );
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `获取群成员失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqGetGroupHistory(
  { groupId, messageSeq }: { groupId: string | number } & { messageSeq?: number | undefined },
  { serializeModelData, legacyReadToolAllowed, getAccess, onebot, isAllowed }: GroupAccess,
): Promise<Output> {
  const g = String(groupId);
  try {
    if (!(await legacyReadToolAllowed())) {
      return {
        content: [
          {
            type: 'text',
            text: '旧只读工具仅在封闭 agent（管理员私聊）模式可用；其它模式请使用带会话令牌的 v2 读工具',
          },
        ],
        isError: true,
      };
    }
  } catch (error) {
    return {
      content: [{ type: 'text', text: `无法确认当前模式，拒绝读取：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
  const a = getAccess();
  if (!isAllowed(a.allowGroups, a.denyGroups, g, a.allowAllWhenEmpty, a.groupAccessMode || a.accessMode)) {
    return { content: [{ type: 'text', text: `拒绝：群 ${g} 不在只读白名单中` }], isError: true };
  }
  try {
    const params: Fields = { group_id: Number(g) };
    if (messageSeq !== undefined) params.message_seq = messageSeq;
    const data = await onebot('get_group_msg_history', params);
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `查询失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqSendGroupMessage(
  {
    groupId,
    message,
    replyToMessageId,
    token,
  }: { groupId: string | number; message: string } & {
    replyToMessageId?: string | number | undefined;
    token?: string | undefined;
  },
  { agentApi, serializeModelData, unquoteJsonString }: MessageService,
): Promise<Output> {
  try {
    const cleanMessage = unquoteJsonString(message);
    const data = await agentApi('/api/send/group', {
      method: 'POST',
      // token 既放 body（兼容旧调用）又放 header：桥接的「agent 流量」判定基于 header，
      // 只带 body 会让这条请求在桥接眼里像控制台请求，绕过 agent 专用的闸门与审计。
      ...(token ? { headers: { 'x-agent-token': token } } : {}),
      body: JSON.stringify({
        groupId: String(groupId),
        message: cleanMessage,
        replyToMessageId,
        token: token || undefined,
      }),
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `发送失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqReply(
  {
    groupId,
    replyToMessageId,
    message,
    token,
  }: { groupId: string | number; replyToMessageId: string | number; message: string } & {
    token?: string | undefined;
  },
  { agentApi, serializeModelData, unquoteJsonString }: MessageService,
): Promise<Output> {
  try {
    const cleanMessage = unquoteJsonString(message);
    const data = await agentApi('/api/send/reply', {
      method: 'POST',
      ...(token ? { headers: { 'x-agent-token': token } } : {}),
      body: JSON.stringify({
        groupId: String(groupId),
        replyToMessageId,
        message: cleanMessage,
        token: token || undefined,
      }),
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `发送失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqSendPrivateMessage(
  {
    userId,
    message,
    replyToMessageId,
    token,
  }: { userId: string | number; message: string } & {
    replyToMessageId?: string | number | undefined;
    token?: string | undefined;
  },
  { agentApi, serializeModelData, unquoteJsonString }: MessageService,
): Promise<Output> {
  try {
    const cleanMessage = unquoteJsonString(message);
    const data = await agentApi('/api/send/private', {
      method: 'POST',
      ...(token ? { headers: { 'x-agent-token': token } } : {}),
      body: JSON.stringify({
        userId: String(userId),
        message: cleanMessage,
        replyToMessageId,
        token: token || undefined,
      }),
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `发送失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqSocialState(
  { key, token }: { key: string; token: string },
  { agentApi, serializeModelData }: ConversationService,
): Promise<Output> {
  try {
    const data = await agentApi(`/api/socialV2/state?key=${encodeURIComponent(key)}`, {
      headers: { 'x-agent-token': token },
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `获取状态失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqReportFeedback(
  {
    key,
    token,
    level,
    message,
  }: { key: string; token: string; message: string } & { level?: 'error' | 'info' | 'warning' | undefined },
  { agentApi, serializeModelData }: ConversationService,
): Promise<Output> {
  try {
    const data = await agentApi('/api/socialV2/feedback', {
      method: 'POST',
      body: JSON.stringify({ key, level, message }),
      headers: { 'x-agent-token': token },
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `反馈失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqGetMyRecentMessages(
  { key, token, limit }: { key: string; token: string } & { limit?: number | undefined },
  { agentApi, serializeModelData }: ConversationService,
): Promise<Output> {
  try {
    const data = await agentApi(
      `/api/socialV2/my-recent?key=${encodeURIComponent(key)}&limit=${limit ?? 10}`,
      { headers: { 'x-agent-token': token } },
    );
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `获取自己消息失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqGetMessageDetail(
  { key, token, messageId }: { key: string; token: string; messageId: string | number },
  { agentApi, serializeModelData }: ConversationService,
): Promise<Output> {
  try {
    const data = await agentApi(
      `/api/socialV2/message-detail?key=${encodeURIComponent(key)}&messageId=${encodeURIComponent(String(messageId))}`,
      { headers: { 'x-agent-token': token } },
    );
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `获取消息详情失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqListFaces(
  {
    key,
    token,
    query,
    category,
    limit,
  }: { key: string; token: string } & {
    query?: string | undefined;
    category?: string | undefined;
    limit?: number | undefined;
  },
  { agentApi }: Pick<ReadContext, 'agentApi'>,
): Promise<Output> {
  try {
    const qs = new URLSearchParams({ key: String(key || '') });
    if (query) qs.set('query', String(query));
    if (category) qs.set('category', String(category));
    if (limit != null) qs.set('limit', String(limit));
    const data = await agentApi(`/api/socialV2/qq-faces?${qs.toString()}`, {
      headers: { 'x-agent-token': token },
    });
    return { content: [{ type: 'text', text: JSON.stringify(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `查询 QQ 黄豆表情列表失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqGetActiveMembers(
  { key, token, limit }: { key: string; token: string } & { limit?: number | undefined },
  { agentApi, serializeModelData }: ConversationService,
): Promise<Output> {
  try {
    const data = await agentApi(
      `/api/socialV2/active-members?key=${encodeURIComponent(key)}&limit=${limit ?? 10}`,
      { headers: { 'x-agent-token': token } },
    );
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `获取活跃成员失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}
