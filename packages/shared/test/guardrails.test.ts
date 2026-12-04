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

describe('trimHashtags and generic tags', () => {
  it('drops generic tags the AI suggested', () => {
    expect(trimHashtags(['#love', '#HandmadeLamps', '#FYP', '#DiwaliDecor'], [], [])).toEqual([
      '#HandmadeLamps',
      '#DiwaliDecor',
    ]);
  });
  it('keeps a generic tag the brand or campaign chose', () => {
    expect(trimHashtags(['#love'], ['#love'], ['#viral'])).toEqual(['#love', '#viral']);
  });
});

describe('applyGuardrails reach checks', () => {
  it('flags a first line that repeats a recent post, for a retry', () => {
    const out = applyGuardrails(
      { ...draft, instagramCaption: 'Light up your home!\nNew range' },
      { ...rules, recentHooks: ['  light up your HOME ', 'Other'] },
    );
    expect(out.issues).toContain('The first line is the same as a recent post. Try a new opening.');
    expect(out.fixable).toContain(
      'The first line is the same as a recent post. Try a new opening.',
    );
  });
  it('never matches an empty first line', () => {
    const out = applyGuardrails(
      { ...draft, instagramCaption: '\nBody' },
      { ...rules, recentHooks: [''] },
    );
    expect(out.issues.join(' ')).not.toContain('recent post');
  });
  it('flags engagement bait, for a retry', () => {
    const out = applyGuardrails(
      { ...draft, facebookCaption: 'Tag a friend who needs this!' },
      rules,
    );
    expect(out.issues).toContain(
      'The caption asks readers to "tag a friend". Try a call to action that fits the post.',
    );
    expect(out.fixable).toHaveLength(1);
  });

  const link =
    "The Instagram caption has a web address. Links can't be tapped on Instagram, so leave it out.";
  it('flags a web address in the Instagram caption, for a retry', () => {
    const out = applyGuardrails(
      { ...draft, instagramCaption: 'A short hook\nShop at https://shop.example.com/' },
      rules,
    );
    expect(out.fixable).toEqual([link]);
  });
  it('flags web addresses in the alternatives once', () => {
    const out = applyGuardrails(
      { ...draft, alternatives: ['Other start\nSee www.shop.com', 'Third start\nhttp://x.com'] },
      rules,
    );
    expect(out.issues).toEqual([link]);
  });
  // guards: pass before and after the change
  it('leaves a web address in the Facebook caption alone', () => {
    const out = applyGuardrails(
      { ...draft, facebookCaption: 'Shop at https://shop.example.com/' },
      rules,
    );
    expect(out.issues).toEqual([]);
  });
  it('does not take a dotted word for a web address', () => {
    const out = applyGuardrails(
      { ...draft, instagramCaption: 'A short hook\nBuilt with Node.js, 2.5 m wide' },
      rules,
    );
    expect(out.issues).toEqual([]);
  });

  const same =
    'Two of the caption versions start the same way. Each version should open differently.';
  it('flags an alternative that opens like the main caption, for a retry', () => {
    const out = applyGuardrails(
      {
        ...draft,
        instagramCaption: 'Brass lamps are back\nMore',
        alternatives: ['Brass lamps are BACK!\nX', 'Why a lamp?\nY'],
      },
      rules,
    );
    expect(out.fixable).toEqual([same]);
  });
  it('flags two alternatives that open alike', () => {
    const out = applyGuardrails(
      { ...draft, alternatives: ['Same start\nA', 'same start.\nB'] },
      rules,
    );
    expect(out.issues).toEqual([same]);
  });
  // guard: passes before and after the change
  it('is quiet when two versions have empty first lines', () => {
    const out = applyGuardrails({ ...draft, alternatives: ['\nA', '\nB'] }, rules);
    expect(out.issues).toEqual([]);
  });

  it('flags the overlap only once when all three openings match', () => {
    const out = applyGuardrails(
      { ...draft, alternatives: ['A short hook', 'A short hook!'] },
      rules,
    );
    expect(out.issues).toEqual([same]);
    expect(out.fixable).toEqual([same]);
  });

  // guard: passes before and after the change
  it('stays quiet without recent hooks', () => {
    expect(applyGuardrails(draft, rules).issues).toEqual([]);
  });
});
