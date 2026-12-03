import { describe, expect, it } from 'vitest';
import { routeDisplayName } from '../src/services/routeLabel';

describe('routeDisplayName', () => {
  it('prefixes plain route names with the word Route', () => {
    expect(routeDisplayName('North Gate')).toBe('Route North Gate');
  });

  it('does not repeat the word Route when the name already contains it', () => {
    expect(routeDisplayName('Route B - Metro Link')).toBe('Route B - Metro Link');
    expect(routeDisplayName('QA Route B - Metro Link')).toBe('QA Route B - Metro Link');
    expect(routeDisplayName('route b')).toBe('route b');
  });

  it('does not treat a word that only starts with route as the prefix', () => {
    expect(routeDisplayName('Routers Loop')).toBe('Route Routers Loop');
  });

  it('falls back when the route is unknown', () => {
    expect(routeDisplayName(undefined)).toBe('Unknown route');
    expect(routeDisplayName('')).toBe('Unknown route');
  });
});
