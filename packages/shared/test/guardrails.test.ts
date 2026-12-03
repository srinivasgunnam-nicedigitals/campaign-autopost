import { describe, expect, it } from 'vitest';
import { addUtm, applyGuardrails, composeCaption, trimHashtags } from '../src/guardrails.js';
import { fromLocalInput, toLocalInput } from '../src/time.js';

const rules = {
  brandHashtags: ['Brand'],
  campaignHashtags: ['#Sale'],
  bannedWords: ['cheap'],
  offer: '30% off',
};
const draft = {
  instagramCaption: 'A short hook\nMore text',
  facebookCaption: 'Hello',
  hashtags: ['#a', '#b', '#c', '#d', '#e', '#f'],
};

describe('trimHashtags', () => {
  it('keeps brand then campaign tags, caps at five, drops duplicates and symbols', () => {
    expect(trimHashtags(['#a', '#b', 'sale', '#c', 'd e!', '#f'], ['Brand'], ['#Sale'])).toEqual([
      '#Brand',
      '#Sale',
      '#a',
      '#b',
      '#c',
    ]);
  });
});

describe('applyGuardrails', () => {
  it('is quiet for a clean draft', () => {
    expect(applyGuardrails(draft, rules).issues).toEqual([]);
  });

  it('flags banned words, risky claims and a percentage the brief does not offer', () => {
    const r = applyGuardrails(
      { ...draft, facebookCaption: 'Cheap and guaranteed: 40% off' },
      rules,
    );
    expect(r.issues.join(' ')).toContain('"cheap"');
    expect(r.issues.join(' ')).toContain('"guaranteed"');
    expect(r.issues.join(' ')).toContain('40%');
  });

  it('does not match a banned word inside another word', () => {
    expect(
      applyGuardrails({ ...draft, facebookCaption: 'Cheaper? Secured!' }, rules).issues,
    ).toEqual([]);
  });

  it('marks an over-long hook as fixable', () => {
    const r = applyGuardrails({ ...draft, instagramCaption: 'x'.repeat(126) }, rules);
    expect(r.fixable).toHaveLength(1);
  });
});

describe('addUtm and composeCaption', () => {
  it('tags the link per platform and keeps existing query values', () => {
    expect(addUtm('https://x.com/p?a=1', 'instagram', 'Diwali Sale')).toBe(
      'https://x.com/p?a=1&utm_source=instagram&utm_medium=social&utm_campaign=diwali-sale',
    );
  });

  it('tags the link where it appears, adds it for Facebook, and appends hashtags', () => {
    const c = composeCaption({
      platform: 'facebook',
      caption: 'Shop now',
      hashtags: ['#a'],
      link: 'https://x.com/',
      campaignName: 'S',
    });
    expect(c).toBe(
      'Shop now\n\nhttps://x.com/?utm_source=facebook&utm_medium=social&utm_campaign=s\n\n#a',
    );
  });
});

describe('India time', () => {
  it('round-trips a datetime-local value', () => {
    expect(fromLocalInput('2026-12-03T18:30')).toBe('2026-12-03T13:00:00.000Z');
    expect(toLocalInput('2026-12-03T13:00:00.000Z')).toBe('2026-12-03T18:30');
    expect(fromLocalInput('tomorrow')).toBeNull();
  });
});
