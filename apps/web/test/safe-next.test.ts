import { describe, expect, it } from 'vitest';
import { safeNext } from '../src/lib/safe-next';

describe('safeNext()', () => {
  it.each([
    ['/', '/'],
    ['/w/brand-a/home', '/w/brand-a/home'],
    ['/invite/abc123', '/invite/abc123'],
    ['/w/a?tab=1#x', '/w/a?tab=1#x'],
  ])('keeps the same-origin path %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([
    ['//evil.com'],
    ['//evil.com/path'],
    ['https://evil.com'],
    ['http://evil.com/'],
    ['javascript:alert(1)'],
    ['/\\evil.com'],
    ['\\\\evil.com'],
    ['/\tevil'],
    ['/\nevil'],
    ['/%2F%2Fevil.com'],
    ['evil.com'],
    [''],
    [' /w/a'],
  ])('rejects %j', (input) => {
    expect(safeNext(input)).toBeNull();
  });

  it('rejects null, undefined and arrays', () => {
    expect(safeNext(null)).toBeNull();
    expect(safeNext(undefined)).toBeNull();
    expect(safeNext(['/a', '/b'])).toBeNull();
  });
});
