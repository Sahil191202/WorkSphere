import { describe, expect, it } from 'vitest';
import { createNodemailerMailer } from '../../src/core/email/mailer.js';

describe('Nodemailer Mailer Service', () => {
  it('dispatches organization invitation with escaped HTML and deep-link token URL', async () => {
    const sent = [];
    const fakeTransport = {
      async sendMail(mail) {
        sent.push(mail);
        return { messageId: 'msg-123' };
      },
    };

    const mailer = createNodemailerMailer({ transporterOverride: fakeTransport });
    const res = await mailer.sendOrganizationInvitation({
      email: 'teammate@acme.dev',
      organizationName: 'Acme <Engineering>',
      role: 'ADMIN',
      token: 'raw-token-abc',
    });

    expect(res.messageId).toBe('msg-123');
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('teammate@acme.dev');
    expect(sent[0].subject).toContain('Acme <Engineering>');
    expect(sent[0].text).toContain('/workspaces?inviteToken=raw-token-abc');
    expect(sent[0].html).toContain('Acme &lt;Engineering&gt;');
    expect(sent[0].html).not.toContain('<Engineering>');
  });

  it('uses Nodemailer jsonTransport cleanly in test environment when no override is supplied', async () => {
    const mailer = createNodemailerMailer();
    const res = await mailer.sendEmailVerification({
      email: 'verify@acme.dev',
      name: 'Alice',
      token: 'verify-tok-1',
    });
    expect(res.messageId).toBeTruthy();
  });

  it('normalizes SMTP failures into 503 EMAIL_DELIVERY_FAILED', async () => {
    const failingTransport = {
      async sendMail() {
        throw new Error('EAUTH Invalid login');
      },
    };
    const mailer = createNodemailerMailer({ transporterOverride: failingTransport });

    await expect(
      mailer.sendPasswordReset({
        email: 'user@acme.dev',
        name: 'Alice',
        token: 'reset-tok-1',
      })
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'EMAIL_DELIVERY_FAILED',
    });
  });
});
