declare module 'grammy' {
  type FieldMap = Record<string, unknown>;
  type FileInfo = { file_path?: string; file_size: number; file_id: string };
  type MediaAction = (
    chat: string | number,
    file: InputFile,
    options: FieldMap,
    signal: AbortSignal,
  ) => Promise<unknown>;
  export class InputFile {
    constructor(data: Buffer, name: string);
  }
  export class Api {
    constructor(token: string, init: { fetch: (url: string, init: RequestInit) => Promise<Response> });
    getMe(signal: AbortSignal): Promise<{ id: number; username: string }>;
    getWebhookInfo(signal: AbortSignal): Promise<{ url: string }>;
    getUpdates(
      opts: FieldMap,
      signal: AbortSignal,
    ): Promise<Array<{ message?: import('./chat-wire.js').TelegramMessage; update_id: number }>>;
    getFile(id: string, signal: AbortSignal): Promise<FileInfo>;
    getUserProfilePhotos(
      id: number,
      opts: FieldMap,
      signal: AbortSignal,
    ): Promise<{ photos: FileInfo[][] }>;
    sendMessage(
      chat: string | number,
      text: string,
      opts: FieldMap,
      signal: AbortSignal,
    ): Promise<unknown>;
    sendVoice: MediaAction;
    sendSticker: MediaAction;
    sendPhoto: MediaAction;
    sendAnimation: MediaAction;
    sendDocument: MediaAction;
  }
}
declare module 'discord.js' {
  export const Events: {
    ClientReady: 'ready';
    ShardResume: 'shardResume';
    ShardReconnecting: 'shardReconnecting';
    Error: 'error';
    ShardDisconnect: 'shardDisconnect';
    MessageCreate: 'messageCreate';
  };
  export const GatewayIntentBits: {
    Guilds: number;
    GuildMessages: number;
    DirectMessages: number;
    MessageContent: number;
  };
  export const Partials: { Channel: number };
  export class Client {
    constructor(cfg: Record<string, unknown>);
    user: import('./chat-wire.js').Account;
    on(event: 'shardDisconnect', fn: (event: { code: number }) => void): this;
    on(event: 'messageCreate', fn: (event: import('./chat-wire.js').DiscordMessage) => void): this;
    on(event: 'ready' | 'shardResume' | 'shardReconnecting' | 'error', fn: () => void): this;
    login(token: string): Promise<string>;
    removeAllListeners(event?: string): this;
    destroy(): Promise<void>;
  }
}
