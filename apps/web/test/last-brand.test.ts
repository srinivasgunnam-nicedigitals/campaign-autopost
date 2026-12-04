import { expect, it } from 'vitest';
import { pickLastBrand } from '../src/lib/last-brand';

const a = { name: 'A', slug: 'a' };
const b = { name: 'B', slug: 'b' };
it('picks the brand in the cookie', () => expect(pickLastBrand([a, b], 'b')).toBe(b));
it('falls back to the first brand for a stale or missing cookie', () => {
  expect(pickLastBrand([a, b], 'gone')).toBe(a);
  expect(pickLastBrand([a, b], undefined)).toBe(a);
});
it('is null with no brands', () => expect(pickLastBrand([], 'a')).toBeNull());
