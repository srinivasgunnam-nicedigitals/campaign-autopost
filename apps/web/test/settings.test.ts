import { describe, expect, it } from 'vitest';
import { OWNER_PATH, switchSlugPath } from '../src/lib/nav';
import {
  assignedTo,
  formatLongDate,
  groupByPlatform,
  inviteSentMessage,
  roleChangedMessage,
  settingsAccess,
} from '../src/lib/settings';

describe('settingsAccess', () => {
  it('mirrors the API: the Owner gets everything', () => {
    expect(settingsAccess({ isOwner: true, role: null })).toEqual({
      brandSettings: true,
      manageTeam: true,
      selfApproval: true,
      readOnly: false,
    });
  });

  it('an admin manages the brand and team, but not self-approval', () => {
    expect(settingsAccess({ isOwner: false, role: 'admin' })).toEqual({
      brandSettings: true,
      manageTeam: true,
      selfApproval: false,
      readOnly: false,
    });
  });

  it.each(['approver', 'creator'] as const)('a %s gets a read-only page', (role) => {
    expect(settingsAccess({ isOwner: false, role })).toEqual({
      brandSettings: false,
      manageTeam: false,
      selfApproval: false,
      readOnly: true,
    });
  });
});

describe('formatLongDate', () => {
  it('writes the date in plain English, day first', () => {
    expect(formatLongDate('2026-12-01T06:30:00.000Z')).toBe('1 December 2026');
  });

  it('uses India time, so a late-evening UTC save is the next day', () => {
    expect(formatLongDate('2026-11-30T20:00:00.000Z')).toBe('1 December 2026');
  });
});

describe('groupByPlatform', () => {
  it('groups in Facebook, Instagram, WhatsApp order and drops empty groups', () => {
    const groups = groupByPlatform([
      { platform: 'whatsapp', externalId: 'w1' },
      { platform: 'facebook', externalId: 'f1' },
      { platform: 'facebook', externalId: 'f2' },
    ]);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.externalId)])).toEqual([
      ['Facebook Pages', ['f1', 'f2']],
      ['WhatsApp numbers', ['w1']],
    ]);
  });
});

describe('assignedTo', () => {
  it('lists the accounts a brand already holds, so a replace keeps them', () => {
    const assets = [
      { externalId: 'a', assignedWorkspace: { slug: 'b', name: 'B' } },
      { externalId: 'c', assignedWorkspace: null },
      { externalId: 'd', assignedWorkspace: { slug: 'other', name: 'O' } },
      { externalId: 'e', assignedWorkspace: { slug: 'b', name: 'B' } },
    ];
    expect([...assignedTo(assets, 'b')]).toEqual(['a', 'e']);
    expect([...assignedTo(assets, 'nobody')]).toEqual([]);
  });
});

describe('roleChangedMessage', () => {
  it.each([
    ['admin', 'sam@example.com is now an admin.'],
    ['approver', 'sam@example.com is now an approver.'],
    ['creator', 'sam@example.com is now a creator.'],
  ] as const)('%s', (role, text) => {
    expect(roleChangedMessage('sam@example.com', role)).toBe(text);
  });
});

describe('Owner tools path', () => {
  it('is /owner, and the brand switcher there goes to the brand Home', () => {
    expect(OWNER_PATH).toBe('/owner');
    expect(switchSlugPath(OWNER_PATH, 'brand-b')).toBe('/w/brand-b/home');
  });
});

describe('inviteSentMessage', () => {
  it('confirms a sent invite', () => {
    expect(inviteSentMessage('sam@example.com', true)).toBe('Invite sent to sam@example.com.');
  });

  it('says so when the invite was saved but the email did not go out', () => {
    expect(inviteSentMessage('sam@example.com', false)).toBe(
      "We saved the invite for sam@example.com, but the email didn't go out. Try again in a few minutes.",
    );
  });
});
