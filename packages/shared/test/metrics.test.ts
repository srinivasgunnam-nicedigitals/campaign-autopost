import { describe, expect, it } from 'vitest';
import { engagement, sumMetrics } from '../src/metrics.js';

const fb = { reach: 100, likes: 5, comments: 2, shares: 1, saves: null, clicks: 7 };
const ig = { reach: 50, likes: 10, comments: 0, shares: null, saves: 3, clicks: null };

describe('sumMetrics', () => {
  it('adds each number across platforms, keeping null only where every platform has none', () => {
    expect(sumMetrics([fb, ig])).toEqual({
      reach: 150,
      likes: 15,
      comments: 2,
      shares: 1,
      saves: 3,
      clicks: 7,
    });
  });
  it('is null when no platform has numbers yet', () => {
    expect(sumMetrics([])).toBeNull();
    expect(sumMetrics([null, null])).toBeNull();
  });
});

describe('engagement', () => {
  it('counts likes, comments, shares and saves', () => {
    expect(engagement(fb)).toBe(8);
    expect(engagement(ig)).toBe(13);
  });
});
