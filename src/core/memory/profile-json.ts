export function safeParseJsonArray(raw: string | null, maxLen = 12): unknown[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.slice(0, maxLen) : [];
  } catch {
    return [];
  }
}
export function safeParseJsonObj(raw: string | null): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
