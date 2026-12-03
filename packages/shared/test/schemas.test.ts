import { describe, expect, it } from 'vitest';
import { LoginBody } from '../src/schemas/auth.js';
import { AcceptInviteBody } from '../src/schemas/invites.js';
import { AccessBody, InvitePersonBody } from '../src/schemas/people.js';

describe('LoginBody', () => {
  it('trims and lower-cases the email', () => {
    const parsed = LoginBody.parse({ email: '  Ana.Khan@Example.COM ', password: 'x' });
    expect(parsed.email).toBe('ana.khan@example.com');
  });
});

const brand = { workspaceId: '6f1c2a34-9c1b-4d7e-8a52-2f4b6c8d9e01', role: 'creator' };

describe('InvitePersonBody', () => {
  it('lower-cases the invited email', () => {
    const parsed = InvitePersonBody.parse({ email: ' A@X.com ', brands: [brand] });
    expect(parsed.email).toBe('a@x.com');
  });
  it('needs at least one brand, each only once', () => {
    expect(InvitePersonBody.safeParse({ email: 'a@x.com', brands: [] }).success).toBe(false);
    const twice = { email: 'a@x.com', brands: [brand, { ...brand, role: 'admin' }] };
    expect(InvitePersonBody.safeParse(twice).success).toBe(false);
  });
});

describe('AccessBody', () => {
  it('allows no brands at all, but no brand twice', () => {
    expect(AccessBody.parse({ brands: [] })).toEqual({ brands: [] });
    expect(AccessBody.safeParse({ brands: [brand, brand] }).success).toBe(false);
  });
});

describe('AcceptInviteBody', () => {
  it('rejects a password shorter than 10 characters', () => {
    expect(AcceptInviteBody.safeParse({ name: 'Ana', password: '123456789' }).success).toBe(false);
  });

  it('accepts a password of exactly 10 characters', () => {
    expect(AcceptInviteBody.safeParse({ name: 'Ana', password: '1234567890' }).success).toBe(true);
  });
});

describe('password length cap', () => {
  it('rejects a login password over 256 characters', () => {
    const r = LoginBody.safeParse({ email: 'a@example.com', password: 'x'.repeat(257) });
    expect(r.success).toBe(false);
    expect(LoginBody.safeParse({ email: 'a@example.com', password: 'x'.repeat(256) }).success).toBe(
      true,
    );
  });
  it('rejects an invite password over 256 characters', () => {
    expect(AcceptInviteBody.safeParse({ name: 'Ana', password: 'x'.repeat(257) }).success).toBe(
      false,
    );
  });
});
