import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/core/database/mongoose.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { SessionModel } from '../../src/modules/auth/session.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';

function extractRefreshCookie(setCookieHeaders = []) {
  const cookieStr = setCookieHeaders.find((c) => c.startsWith('ws_refresh_token='));
  if (!cookieStr) return null;
  return cookieStr.split(';')[0];
}

describe('Module 1: Auth & Session Security Integration Tests', () => {
  const sentEmails = [];
  const fakeMailer = {
    async sendEmailVerification(payload) {
      sentEmails.push({ type: 'verify', ...payload });
    },
    async sendPasswordReset(payload) {
      sentEmails.push({ type: 'reset', ...payload });
    },
  };

  const authService = createAuthService({ mailer: fakeMailer });
  const app = createApp({ authService });

  beforeAll(async () => {
    await connectDatabase(env.MONGO_URI);
    await UserModel.syncIndexes();
    await SessionModel.syncIndexes();
  });

  beforeEach(async () => {
    sentEmails.length = 0;
    await UserModel.deleteMany({});
    await SessionModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('registers a user, hides secrets, prevents duplicate email, and verifies email', async () => {
    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Engineer',
      email: 'Alice@WorkSphere.dev',
      password: 'StrongPassword123!',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.email).toBe('alice@worksphere.dev');
    expect(regRes.body.data.user.isEmailVerified).toBe(false);
    expect(regRes.body.data.user.passwordHash).toBeUndefined();
    expect(sentEmails).toHaveLength(1);

    // Duplicate registration must fail with 409
    const dupRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Clone',
      email: 'alice@worksphere.dev',
      password: 'StrongPassword123!',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('EMAIL_IN_USE');

    // Verify email using token dispatched to mailer
    const verifyToken = sentEmails[0].token;
    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.user.isEmailVerified).toBe(true);

    // Reusing consumed verification token fails
    const replayVerify = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyToken });
    expect(replayVerify.status).toBe(400);
  });

  it('logs in with HttpOnly refresh cookie, reads/updates profile safely', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Bob Builder',
      email: 'bob@worksphere.dev',
      password: 'StrongPassword123!',
    });

    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@worksphere.dev',
      password: 'WrongPassword!',
    });
    expect(badLogin.status).toBe(401);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@worksphere.dev',
      password: 'StrongPassword123!',
    });
    expect(loginRes.status).toBe(200);
    const { accessToken } = loginRes.body.data;
    expect(accessToken).toBeTruthy();

    const setCookies = loginRes.headers['set-cookie'];
    const cookieHeader = extractRefreshCookie(setCookies);
    expect(cookieHeader).toBeTruthy();
    expect(setCookies.join(';')).toContain('HttpOnly');
    expect(setCookies.join(';')).toContain('Path=/api/v1/auth');

    const meRes = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('bob@worksphere.dev');

    // Ensure privilege escalation fields cannot be mass-assigned via PATCH /users/me
    const patchRes = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Bob Staff', isSuperAdmin: true });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.user.name).toBe('Bob Staff');
    expect(patchRes.body.data.user.isSuperAdmin).toBe(false);
  });

  it('rotates refresh tokens and revokes entire token family on stolen token replay', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Charlie Security',
      email: 'charlie@worksphere.dev',
      password: 'StrongPassword123!',
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'charlie@worksphere.dev',
      password: 'StrongPassword123!',
    });
    const cookieT1 = extractRefreshCookie(loginRes.headers['set-cookie']);

    // Legitimate client rotates T1 -> T2
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [cookieT1]);
    expect(refreshRes.status).toBe(200);
    const accessToken2 = refreshRes.body.data.accessToken;
    const cookieT2 = extractRefreshCookie(refreshRes.headers['set-cookie']);
    expect(cookieT2).not.toBe(cookieT1);

    // Attacker replays stolen T1 -> triggers TOKEN_REUSE_DETECTED for the entire family
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [cookieT1]);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('REFRESH_TOKEN_REVOKED');

    // Legitimate T2 and accessToken2 must now ALSO be revoked immediately
    const victimRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [cookieT2]);
    expect(victimRefresh.status).toBe(401);

    const victimApiCall = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken2}`);
    expect(victimApiCall.status).toBe(401);
    expect(victimApiCall.body.error.code).toBe('SESSION_REVOKED');
  });

  it('supports multi-device session listing, remote device revocation, and logout', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Dana MultiDevice',
      email: 'dana@worksphere.dev',
      password: 'StrongPassword123!',
    });

    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .set('User-Agent', 'Desktop-Chrome')
      .send({ email: 'dana@worksphere.dev', password: 'StrongPassword123!' });

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .set('User-Agent', 'Mobile-Safari')
      .send({ email: 'dana@worksphere.dev', password: 'StrongPassword123!' });

    const tokenA = loginA.body.data.accessToken;
    const tokenB = loginB.body.data.accessToken;

    const sessionsRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(sessionsRes.status).toBe(200);
    expect(sessionsRes.body.data.sessions).toHaveLength(2);

    const deviceBSession = sessionsRes.body.data.sessions.find(
      (s) => s.userAgent === 'Mobile-Safari'
    );
    expect(deviceBSession.isCurrent).toBe(false);

    // Device A revokes Device B
    const revokeRes = await request(app)
      .delete(`/api/v1/auth/sessions/${deviceBSession._id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(revokeRes.status).toBe(200);

    // Device B immediately loses API access
    const deviceBCall = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(deviceBCall.status).toBe(401);

    // Device A logs out -> tokenA immediately rejected
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(logoutRes.status).toBe(200);

    const afterLogout = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(afterLogout.status).toBe(401);
  });

  it('prevents email enumeration on forgot-password and revokes all sessions on reset', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Evan Reset',
      email: 'evan@worksphere.dev',
      password: 'OldPassword123!',
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'evan@worksphere.dev',
      password: 'OldPassword123!',
    });
    const oldAccessToken = loginRes.body.data.accessToken;

    // Unknown email still returns generic 200 without sending email
    const unknownForgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nobody@worksphere.dev' });
    expect(unknownForgot.status).toBe(200);
    expect(sentEmails.filter((e) => e.type === 'reset')).toHaveLength(0);

    // Real email dispatches reset token
    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'evan@worksphere.dev' });
    expect(forgotRes.status).toBe(200);
    const resetEmails = sentEmails.filter((e) => e.type === 'reset');
    expect(resetEmails).toHaveLength(1);

    // Complete reset
    const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: resetEmails[0].token,
      newPassword: 'NewPassword456!',
    });
    expect(resetRes.status).toBe(200);

    // Old session must be revoked
    const oldTokenCheck = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${oldAccessToken}`);
    expect(oldTokenCheck.status).toBe(401);

    // Old password fails, new password succeeds
    const oldPassLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'evan@worksphere.dev',
      password: 'OldPassword123!',
    });
    expect(oldPassLogin.status).toBe(401);

    const newPassLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'evan@worksphere.dev',
      password: 'NewPassword456!',
    });
    expect(newPassLogin.status).toBe(200);
  });
});
