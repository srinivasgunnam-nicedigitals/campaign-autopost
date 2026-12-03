import type { PostSummary } from '@cap/shared';
import { describe, expect, it } from 'vitest';
import { filterPosts, metricsLine, POST_FILTERS, postDate } from '../src/lib/posts';

const post = (over: Partial<PostSummary>): PostSummary => ({
  id: 'x',
  status: 'draft',
  campaignName: null,
  platforms: ['instagram'],
  caption: '',
  scheduledAt: null,
  authorName: 'Ana',
  mediaKind: 'image',
  sendBackNote: null,
  publishedAt: null,
  metrics: null,
  ...over,
});

const posts = [
  post({ id: 'd', status: 'draft', caption: 'Fresh bread every morning' }),
  post({ id: 'w', status: 'in_review', campaignName: 'Diwali Sale' }),
  post({ id: 's', status: 'approved', scheduledAt: '2026-12-20T06:30:00Z' }),
  post({ id: 'p', status: 'published', publishedAt: '2026-12-01T06:30:00Z' }),
  post({ id: 'f', status: 'failed' }),
];
const ids = (list: PostSummary[]) => list.map((p) => p.id);

describe('filterPosts', () => {
  it('keeps everything for All and an unknown filter', () => {
    expect(ids(filterPosts(posts, 'all', ''))).toEqual(['d', 'w', 's', 'p', 'f']);
    expect(ids(filterPosts(posts, 'nonsense', ''))).toEqual(['d', 'w', 's', 'p', 'f']);
  });

  it('has one tab per stage of a post', () => {
    expect(POST_FILTERS.map((f) => f.label)).toEqual([
      'All',
      'Drafts',
      'Waiting for approval',
      'Scheduled',
      'Posted',
      'Did not go out',
    ]);
    expect(ids(filterPosts(posts, 'posted', ''))).toEqual(['p']);
    expect(ids(filterPosts(posts, 'waiting', ''))).toEqual(['w']);
  });

  it('searches the caption and campaign name, ignoring capitals', () => {
    expect(ids(filterPosts(posts, 'all', 'BREAD'))).toEqual(['d']);
    expect(ids(filterPosts(posts, 'all', ' diwali '))).toEqual(['w']);
  });
});

describe('postDate', () => {
  it('prefers when it went out, then when it is due', () => {
    expect(postDate(posts[3] as PostSummary)).toEqual({
      label: 'Posted',
      at: '2026-12-01T06:30:00Z',
    });
    expect(postDate(posts[2] as PostSummary)).toEqual({
      label: 'Goes out',
      at: '2026-12-20T06:30:00Z',
    });
    expect(postDate(posts[0] as PostSummary)).toBeNull();
  });
});

describe('metricsLine', () => {
  it('reads as a sentence and leaves out what Meta did not report', () => {
    expect(
      metricsLine({ reach: 1200, likes: 1, comments: 3, shares: null, saves: 0, clicks: null }),
    ).toBe('1,200 reached · 1 like · 3 comments · 0 saves');
  });
});
