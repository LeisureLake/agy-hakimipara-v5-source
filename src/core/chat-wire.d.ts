// Public payload shapes shared by the optional SDKs and their protocol parsers.
import type { TelegramMedia } from './bot-images.js';
type Fields = Record<string, unknown>;
type Entity = { offset: number; length: number; type: string };
export interface TelegramReplyMessage extends TelegramMedia {
  message_id?: number;
  from?: { id: number; first_name?: string; is_bot?: boolean };
  text?: string;
  caption?: string;
  voice?: { file_id?: string; duration?: number; file_size?: number };
  forum_topic_created?: unknown;
}
export interface TelegramMessage extends TelegramMedia {
  message_id: number;
  chat: { type: string; id: number; title?: string };
  from?: { id: number; is_bot: boolean; first_name: string };
  message_thread_id?: number;
  is_topic_message?: boolean;
  reply_to_message?: TelegramReplyMessage;
  quote?: { text?: string };
  text?: string;
  sender_chat?: unknown;
  voice?: { file_id: string; duration: number; file_size: number };
  caption?: string;
  caption_entities?: Entity[];
  entities?: Entity[] | undefined;
}
export type Account = {
  id: string;
  username: string;
  bot?: boolean;
  displayAvatarURL?(opts: Fields): string;
};
type Attachment = { contentType: string; size: number; duration: number; url: string };
export type DiscordMessage = {
  id: string;
  channelId: string;
  author: Account;
  content: string;
  guildId: string | null;
  channel: { name?: string; send(opts: Fields): Promise<unknown> };
  mentions: { repliedUser?: Account };
  webhookId?: string;
  system?: boolean;
  attachments?: { find(test: (item: Attachment) => boolean): Attachment | undefined };
};
