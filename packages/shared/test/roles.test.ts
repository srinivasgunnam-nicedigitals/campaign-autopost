import { describe, expect, it } from 'vitest';
import { type Action, can, type Role } from '../src/roles.js';

const ALL_ACTIONS: Action[] = [
  'post.create',
  'post.approve',
  'post.schedule',
  'brand.settings',
  'team.manage',
  'accounts.connect',
  'workspace.create',
  'workspace.selfApproval',
];

const OWNER_ONLY: Action[] = [
  'team.manage',
  'accounts.connect',
  'workspace.create',
  'workspace.selfApproval',
];

const ROLE_ACTIONS: Record<Role, Action[]> = {
  creator: ['post.create'],
  approver: ['post.create', 'post.approve', 'post.schedule'],
  admin: ['post.create', 'post.approve', 'post.schedule', 'brand.settings'],
};

describe('can', () => {
  for (const role of Object.keys(ROLE_ACTIONS) as Role[]) {
    it(`grants ${role} exactly its workspace actions`, () => {
      for (const action of ALL_ACTIONS) {
        const expected = ROLE_ACTIONS[role].includes(action);
        expect(can({ isOwner: false, role }, action), `${role} ${action}`).toBe(expected);
      }
    });
  }

  it('grants owner-only actions only to the Owner', () => {
    for (const action of OWNER_ONLY) {
      expect(can({ isOwner: true, role: null }, action)).toBe(true);
      expect(can({ isOwner: false, role: 'admin' }, action)).toBe(false);
      expect(can({ isOwner: false, role: null }, action)).toBe(false);
    }
  });

  it('gives the Owner every action even without a workspace role', () => {
    for (const action of ALL_ACTIONS) {
      expect(can({ isOwner: true, role: null }, action), action).toBe(true);
    }
  });

  it('gives a non-owner with no role nothing', () => {
    for (const action of ALL_ACTIONS) {
      expect(can({ isOwner: false, role: null }, action), action).toBe(false);
    }
  });
});
