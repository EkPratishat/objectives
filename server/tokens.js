import crypto from 'node:crypto';

const key = (config) => config.sessionSecret || 'dev-only-secret';
export const unsubscribeToken = (config, userId) =>
  crypto.createHmac('sha256', key(config)).update(`unsub:${userId}`).digest('base64url');

export function verifyUnsubscribeToken(config, userId, token) {
  const a = Buffer.from(unsubscribeToken(config, userId));
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
