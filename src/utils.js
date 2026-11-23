import { randomUUID } from 'node:crypto';
export const uid = () => randomUUID();
export const now = () => new Date().toISOString();
export function assert(condition, message) {
  if (!condition) throw new Error(message);
}
export function safeJsonParse(value, fallback = {}) {
  try { return JSON.parse(value); } catch { return fallback; }
}
export function textValue(value, limit = 3000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}
