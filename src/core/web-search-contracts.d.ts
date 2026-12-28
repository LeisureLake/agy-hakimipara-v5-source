export type Fields = Record<string, unknown>;

export type Hit = {
  title?: string;
  url?: string;
  snippet?: string;
  publishedAt?: string;
  description?: string;
};

export type SearchBlock = { type: string; citations?: Fields[]; content?: Fields[] };
