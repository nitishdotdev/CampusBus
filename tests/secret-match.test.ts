import { describe, expect, it } from 'vitest';
import { secretMatches } from '../apps/api/src/security/secrets';

describe('secretMatches (constant-time bootstrap secret check)', () => {
  it('accepts the exact secret', () => {
    expect(secretMatches('s3cret-value-123', 's3cret-value-123')).toBe(true);
  });

  it('rejects a wrong secret of the same length', () => {
    expect(secretMatches('s3cret-value-124', 's3cret-value-123')).toBe(false);
  });

  it('rejects a prefix, a longer value and a different length', () => {
    expect(secretMatches('s3cret', 's3cret-value-123')).toBe(false);
    expect(secretMatches('s3cret-value-123-extra', 's3cret-value-123')).toBe(false);
  });

  it('rejects a missing header and repeated headers', () => {
    expect(secretMatches(undefined, 's3cret')).toBe(false);
    expect(secretMatches(['s3cret', 's3cret'], 's3cret')).toBe(false);
  });

  it('never matches when no secret is configured, even for an empty header', () => {
    expect(secretMatches('', '')).toBe(false);
    expect(secretMatches('anything', '')).toBe(false);
  });

  it('is case-sensitive and whitespace-sensitive', () => {
    expect(secretMatches('S3CRET', 's3cret')).toBe(false);
    expect(secretMatches(' s3cret', 's3cret')).toBe(false);
  });
});
