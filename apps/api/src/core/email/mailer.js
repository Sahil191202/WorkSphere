import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { ServiceUnavailableError } from '../errors/AppError.js';
import { logger } from '../logger/logger.js';

function resolveFromAddress() {
  if (env.EMAIL_FROM.includes('worksphere.local') && env.SMTP_USER.includes('@')) {
    return `WorkSphere <${env.SMTP_USER}>`;
  }
  return env.EMAIL_FROM;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderEmailShell({ heading, bodyHtml, ctaLabel, ctaUrl, footerNote }) {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f8f9fb; padding:32px 16px; color:#111827;">
      <div style="max-width:520px; margin:0 auto; background:#ffffff; border:1px solid #e5e7eb; border-radius:8px; padding:28px;">
        <div style="font-size:14px; font-weight:600; color:#4f46e5; margin-bottom:16px;">WorkSphere</div>
        <h1 style="font-size:18px; font-weight:600; margin:0 0 12px; color:#111827;">${escapeHtml(heading)}</h1>
        <div style="font-size:14px; line-height:1.6; color:#4b5563;">${bodyHtml}</div>
        ${
          ctaUrl
            ? `<div style="margin:24px 0;"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block; background:#4f46e5; color:#ffffff; text-decoration:none; font-size:14px; font-weight:500; padding:10px 18px; border-radius:6px;">${escapeHtml(ctaLabel)}</a></div>`
            : ''
        }
        ${footerNote ? `<p style="font-size:12px; color:#6b7280; margin:16px 0 0; border-top:1px solid #e5e7eb; padding-top:14px;">${footerNote}</p>` : ''}
      </div>
    </div>
  `;
}

/**
 * Creates a Nodemailer-backed email dispatcher.
 * - Production / configured dev: uses SMTP_HOST/PORT/USER/PASS with connection pooling.
 * - Unconfigured dev: creates an Ethereal test inbox and logs clickable preview URLs.
 * - Test env: uses Nodemailer's jsonTransport (no outbound network calls).
 */
export function createNodemailerMailer({ transporterOverride = null } = {}) {
  let transporterPromise = null;

  async function getTransporter() {
    if (transporterOverride) return transporterOverride;
    if (transporterPromise) return transporterPromise;

    transporterPromise = (async () => {
      if (env.NODE_ENV === 'test') {
        return nodemailer.createTransport({ jsonTransport: true });
      }

      if (env.SMTP_HOST) {
        return nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_SECURE,
          pool: true,
          maxConnections: 5,
          connectionTimeout: 5000,
          greetingTimeout: 5000,
          socketTimeout: 10000,
          ...(env.SMTP_USER
            ? {
                auth: {
                  user: env.SMTP_USER,
                  pass: env.SMTP_PASS,
                },
              }
            : {}),
        });
      }

      const testAccount = await nodemailer.createTestAccount();
      logger.info(
        { etherealUser: testAccount.user },
        'SMTP_HOST not set; using Nodemailer Ethereal test inbox for development emails'
      );

      return nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });
    })();

    return transporterPromise;
  }

  async function dispatch({ to, subject, text, html, template }) {
    try {
      const transporter = await getTransporter();
      const from = resolveFromAddress();
      const info = await transporter.sendMail({
        from,
        to,
        subject,
        text,
        html,
      });

      const previewUrl = nodemailer.getTestMessageUrl(info) || null;
      logger.info(
        { from, to, template, messageId: info.messageId, ...(previewUrl ? { previewUrl } : {}) },
        'Email dispatched via Nodemailer'
      );
      return { messageId: info.messageId, previewUrl };
    } catch (err) {
      // Reset cached transporter in case an Ethereal or pooled connection went stale
      transporterPromise = null;
      logger.error({ err, to, template }, 'Nodemailer failed to dispatch email');
      throw new ServiceUnavailableError(
        'Email delivery failed. Please verify SMTP configuration.',
        'EMAIL_DELIVERY_FAILED'
      );
    }
  }

  return {
    async sendOrganizationInvitation({ email, organizationName, role, token }) {
      const inviteUrl = `${env.APP_URL}/workspaces?inviteToken=${encodeURIComponent(token)}`;
      const safeOrg = escapeHtml(organizationName);
      const safeRole = escapeHtml(role);

      return dispatch({
        to: email,
        template: 'organization_invitation',
        subject: `Invitation to join ${organizationName} on WorkSphere`,
        text: [
          `You have been invited to join "${organizationName}" on WorkSphere as ${role}.`,
          '',
          `Accept or decline here: ${inviteUrl}`,
          `Or paste this invitation token on the Workspaces page: ${token}`,
          '',
          'This invitation expires in 7 days.',
        ].join('\n'),
        html: renderEmailShell({
          heading: `Join ${organizationName}`,
          bodyHtml: `<p style="margin:0 0 12px;">You have been invited to join <strong>${safeOrg}</strong> on WorkSphere with the role <strong>${safeRole}</strong>.</p><p style="margin:0;">Sign in with <strong>${escapeHtml(email)}</strong> and click below to accept or decline.</p>`,
          ctaLabel: 'Respond to invitation',
          ctaUrl: inviteUrl,
          footerNote: `If the button does not work, open ${escapeHtml(env.APP_URL)}/workspaces and paste token:<br/><code style="word-break:break-all;">${escapeHtml(token)}</code>`,
        }),
      });
    },

    async sendEmailVerification({ email, name, token }) {
      const verifyUrl = `${env.APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
      return dispatch({
        to: email,
        template: 'email_verification',
        subject: 'Verify your WorkSphere email address',
        text: `Hi ${name},\n\nVerify your email using this token: ${token}\nLink: ${verifyUrl}\n`,
        html: renderEmailShell({
          heading: 'Verify your email address',
          bodyHtml: `<p style="margin:0;">Hi ${escapeHtml(name)}, please confirm your WorkSphere email address to complete your account setup.</p>`,
          ctaLabel: 'Verify email',
          ctaUrl: verifyUrl,
          footerNote: `Verification token: <code style="word-break:break-all;">${escapeHtml(token)}</code>`,
        }),
      });
    },

    async sendPasswordReset({ email, name, token }) {
      const resetUrl = `${env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
      return dispatch({
        to: email,
        template: 'password_reset',
        subject: 'Reset your WorkSphere password',
        text: `Hi ${name},\n\nReset your password using this token (valid 30 minutes): ${token}\nLink: ${resetUrl}\n`,
        html: renderEmailShell({
          heading: 'Password reset request',
          bodyHtml: `<p style="margin:0;">Hi ${escapeHtml(name)}, use the link below to reset your password. This link expires in 30 minutes.</p>`,
          ctaLabel: 'Reset password',
          ctaUrl: resetUrl,
          footerNote: `If you did not request this, you can safely ignore this email. Reset token: <code style="word-break:break-all;">${escapeHtml(token)}</code>`,
        }),
      });
    },
  };
}

export const mailer = createNodemailerMailer();
