import { eq, schema } from '@cap/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOwnerInvite } from '../src/cli/create-owner.js';
import { buildTestApp } from './helpers/app.js';

let t: Awaited<ReturnType<typeof buildTestApp>>;
const APP_URL = 'http://localhost:3000';
const tokenOf = (link: string) => link.slice(`${APP_URL}/invite/`.length);
const accept = (token: string) =>
  t.app.inject({
    method: 'POST',
    url: `/api/invites/${token}/accept`,
    payload: { name: 'First Owner', password: 'pw-pw-pw-pw-pw' },
    remoteAddress: '10.3.0.1',
  });

beforeAll(async () => {
  t = await buildTestApp();
});
afterAll(async () => {
  await t.teardown();
});

describe('createOwnerInvite', () => {
  it('returns a link whose token creates an Owner, with a system audit row', async () => {
    const link = await createOwnerInvite(t.db, '  First@Example.COM ', `${APP_URL}/`);
    expect(link.startsWith(`${APP_URL}/invite/`)).toBe(true);
    const res = await accept(tokenOf(link));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ email: 'first@example.com', isOwner: true });
    const [user] = await t.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'first@example.com'));
    expect(user?.isOwner).toBe(true);
    const audits = await t.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'invite.create'));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorId: null, detail: { via: 'cli' } });
  });

  it('a second run returns a new link and invalidates the old one', async () => {
    const first = await createOwnerInvite(t.db, 'again@example.com', APP_URL);
    const second = await createOwnerInvite(t.db, 'again@example.com', APP_URL);
    expect(second).not.toBe(first);
    expect((await accept(tokenOf(first))).statusCode).toBe(410);
    expect((await accept(tokenOf(second))).statusCode).toBe(200);
  });
});
