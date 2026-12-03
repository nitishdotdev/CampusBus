import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Constant-time check of a shared secret supplied in a request header.
 * Both values are hashed first, so the comparison time does not reveal the
 * secret's content or its length. A missing or empty expected secret never matches.
 */
export function secretMatches(provided: string | string[] | undefined, expected: string): boolean {
  if (!expected || typeof provided !== 'string') return false;
  const a = createHash('sha256').update(provided, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}
