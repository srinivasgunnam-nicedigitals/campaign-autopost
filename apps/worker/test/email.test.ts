import { describe, expect, it } from 'vitest';
import { describeFailure, handleEmailJob } from '../src/email.js';

const link = 'http://localhost:3000/invite/abc123';
const mk = () => {
  const sent: { to: string; subject: string; text: string; html: string }[] = [];
  return { sent, mailer: { send: async (m: (typeof sent)[number]) => void sent.push(m) } };
};

describe('handleEmailJob', () => {
  it('sends one brand invite with the subject and link in text and html', async () => {
    const { sent, mailer } = mk();
    await handleEmailJob(
      {
        id: '1',
        data: { kind: 'invite', to: 'a@b.com', inviterName: 'Sam', workspaceName: 'Acme', link },
      },
      mailer,
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('a@b.com');
    expect(sent[0]?.subject).toBe("You're invited to Acme on Campaign Posting");
    expect(sent[0]?.text).toContain(link);
    expect(sent[0]?.html).toContain(link);
    expect(sent[0]?.text).toContain('Sam');
    expect(sent[0]?.text).toContain('This link works for 7 days.');
  });

  it('words an Owner invite as such', async () => {
    const { sent, mailer } = mk();
    await handleEmailJob(
      {
        id: '2',
        data: { kind: 'invite', to: 'a@b.com', inviterName: 'Sam', workspaceName: null, link },
      },
      mailer,
    );
    expect(sent[0]?.subject).toBe("You're invited to Campaign Posting as an Owner");
    expect(sent[0]?.text).toContain('as an Owner');
  });

  it('escapes user-provided names in the html', async () => {
    const { sent, mailer } = mk();
    await handleEmailJob(
      {
        id: '3',
        data: {
          kind: 'invite',
          to: 'a@b.com',
          inviterName: '<script>x</script>',
          workspaceName: 'A & "B"',
          link,
        },
      },
      mailer,
    );
    expect(sent[0]?.html).not.toContain('<script>');
    expect(sent[0]?.html).toContain('&lt;script&gt;');
    expect(sent[0]?.html).toContain('A &amp; &quot;B&quot;');
  });

  it('never logs the link or the full address', async () => {
    const { mailer } = mk();
    const lines: string[] = [];
    await handleEmailJob(
      {
        id: '4',
        data: { kind: 'invite', to: 'a@b.com', inviterName: 'S', workspaceName: null, link },
      },
      mailer,
      { info: (m) => lines.push(JSON.stringify(m)) },
    );
    expect(lines.join('')).not.toContain('abc123');
    expect(lines.join('')).toContain('b.com');
    expect(lines.join('')).not.toContain('a@b.com');
  });
});

describe('describeFailure', () => {
  it('reports job id, domain and error name/code but never the message', () => {
    const err = Object.assign(new Error('550 rejected a@b.com: http://x/invite/abc123'), {
      code: 'EENVELOPE',
    });
    const out = describeFailure(
      {
        id: '9',
        attemptsMade: 2,
        data: { kind: 'invite', to: 'a@b.com', inviterName: 'S', workspaceName: null, link },
      },
      err,
    );
    expect(out).toMatchObject({ jobId: '9', domain: 'b.com', errorCode: 'EENVELOPE' });
    expect(JSON.stringify(out)).not.toContain('a@b.com');
    expect(JSON.stringify(out)).not.toContain('abc123');
  });
});
