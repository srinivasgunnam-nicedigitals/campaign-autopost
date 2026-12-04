import { describe, expect, it } from 'vitest';
import { type Brief, briefText, SYSTEM } from '../src/ai/prompt.js';

const brief: Brief = {
  brandName: 'Lamps Co',
  voice: '',
  bannedWords: [],
  brandHashtags: [],
  bestPosts: [],
  campaign: null,
  note: '',
  isVideo: false,
  recentPosts: [],
};

describe('prompt', () => {
  it('tells the AI to write for search and reach', () => {
    for (const phrase of [
      'words people would search for',
      'No generic tags',
      'engagement bait',
      'do not put a call to action in instagram.hook',
      'leads with the benefit to the reader',
      'opens with a question',
      'said once',
      'Never write a web address',
      'added to Facebook automatically',
      'differently in each of the three versions',
      'do not repeat the openings',
      'keep the brand and campaign hashtags',
    ]) {
      expect(SYSTEM).toContain(phrase);
    }
  });

  it('no longer asks for a call to action in the Facebook caption itself', () => {
    expect(SYSTEM).toContain('facebook.caption: without hashtags and without a call to action');
  });

  it('lists recent posts with their hashtags', () => {
    const text = briefText({
      ...brief,
      recentPosts: [
        { caption: 'First old one', hashtags: ['#LampsCo', '#BrassLamps'] },
        { caption: 'Second old one', hashtags: [] },
      ],
    });
    expect(text).toContain('Recent posts from this brand.');
    expect(text).toContain('First old one\nHashtags: #LampsCo #BrassLamps\n---\nSecond old one');
    expect(text).not.toContain('Second old one\nHashtags');
  });
  // guard: passes before and after the change
  it('leaves the block out when there are none', () => {
    expect(briefText(brief)).not.toContain('Recent posts');
  });
});
