import { describe, expect, it } from 'vitest';
import { LoginBody } from '../src/schemas/auth.js';
import { AcceptInviteBody, InviteBody } from '../src/schemas/invites.js';

describe('LoginBody', () => {
  it('trims and lower-cases the email', () => {
    const parsed = LoginBody.parse({ email: '  Ana.Khan@Example.COM ', password: 'x' });
    expect(parsed.email).toBe('ana.khan@example.com');
  });
});

describe('InviteBody', () => {
  it('lower-cases the invited email', () => {
    const parsed = InviteBody.parse({ email: 'New.Member@Example.com', role: 'creator' });
    expect(parsed.email).toBe('new.member@example.com');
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
