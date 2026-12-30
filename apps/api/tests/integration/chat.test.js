import http from 'node:http';
import { io as createSocketClient } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/core/database/mongoose.js';
import { SessionModel } from '../../src/modules/auth/session.model.js';
import { ChannelModel } from '../../src/modules/chat/channel.model.js';
import { MessageModel } from '../../src/modules/chat/message.model.js';
import { ProjectModel } from '../../src/modules/projects/project.model.js';
import { InvitationModel } from '../../src/modules/tenants/invitation.model.js';
import { MembershipModel } from '../../src/modules/tenants/membership.model.js';
import { OrganizationModel } from '../../src/modules/tenants/organization.model.js';
import { createTenantService } from '../../src/modules/tenants/tenant.service.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { initSocketServer } from '../../src/sockets/socketServer.js';

async function registerAndLogin(app, { name, email, password = 'StrongPassword123!' }) {
  await request(app).post('/api/v1/auth/register').send({ name, email, password });
  const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
  return {
    user: loginRes.body.data.user,
    token: loginRes.body.data.accessToken,
  };
}

function connectSocket(port, token) {
  return new Promise((resolve, reject) => {
    const client = createSocketClient(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    client.once('connect', () => resolve(client));
    client.once('connect_error', (err) => reject(err));
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

function waitForEvent(socket, event) {
  return new Promise((resolve) => {
    socket.once(event, (data) => resolve(data));
  });
}

describe('Module 6: Real-Time Chat, Cursor Pagination, Presence & Isolation Tests', () => {
  const sentInvites = [];
  const tenantService = createTenantService({
    mailer: {
      async sendOrganizationInvitation(payload) {
        sentInvites.push(payload);
      },
    },
  });

  const app = createApp({ tenantService });
  let httpServer;
  let ioServer;
  let serverPort;

  async function addOrgMember({ ownerToken, orgId, user, role }) {
    await request(app)
      .post(`/api/v1/orgs/${orgId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: user.user.email, role });
    const invite = sentInvites[sentInvites.length - 1];
    await request(app)
      .post('/api/v1/orgs/invitations/accept')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ token: invite.token });
  }

  beforeAll(async () => {
    const isolatedUri = env.MONGO_URI.replace('/worksphere_test', '/worksphere_test_chat');
    await connectDatabase(isolatedUri);
    await Promise.all([
      UserModel.syncIndexes(),
      SessionModel.syncIndexes(),
      OrganizationModel.syncIndexes(),
      MembershipModel.syncIndexes(),
      InvitationModel.syncIndexes(),
      ProjectModel.syncIndexes(),
      ChannelModel.syncIndexes(),
      MessageModel.syncIndexes(),
    ]);

    httpServer = http.createServer(app);
    ioServer = initSocketServer(httpServer);
    app.set('io', ioServer);

    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        serverPort = httpServer.address().port;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    sentInvites.length = 0;
    await Promise.all([
      UserModel.deleteMany({}),
      SessionModel.deleteMany({}),
      OrganizationModel.deleteMany({}),
      MembershipModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      InvitationModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      ProjectModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      ChannelModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      MessageModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
    ]);
  });

  afterAll(async () => {
    ioServer?.close();
    await new Promise((resolve) => httpServer.close(resolve));
    await disconnectDatabase();
  });

  it('enforces concurrent DM uniqueness, cursor pagination, idempotency, and guest/cross-tenant channel scoping', async () => {
    const [alice, emp, guest, bob] = await Promise.all([
      registerAndLogin(app, { name: 'Alice Owner', email: 'alice@c1.dev' }),
      registerAndLogin(app, { name: 'Eva Dev', email: 'eva@c1.dev' }),
      registerAndLogin(app, { name: 'Gus Guest', email: 'gus@c1.dev' }),
      registerAndLogin(app, { name: 'Bob OrgB', email: 'bob@b1.dev' }),
    ]);

    const [orgARes, orgBRes] = await Promise.all([
      request(app)
        .post('/api/v1/orgs')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ name: 'Chat Org A', slug: 'chat-org-a' }),
      request(app)
        .post('/api/v1/orgs')
        .set('Authorization', `Bearer ${bob.token}`)
        .send({ name: 'Chat Org B', slug: 'chat-org-b' }),
    ]);
    const orgAId = orgARes.body.data.organization._id;
    const orgBId = orgBRes.body.data.organization._id;

    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: emp, role: 'EMPLOYEE' });
    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: guest, role: 'GUEST' });

    // Concurrent 1:1 DM creation between Alice and Eva yields ONE shared DM channel
    const [dm1, dm2] = await Promise.all([
      request(app)
        .post(`/api/v1/orgs/${orgAId}/channels`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ type: 'DM', participantIds: [emp.user._id] }),
      request(app)
        .post(`/api/v1/orgs/${orgAId}/channels`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({ type: 'DM', participantIds: [alice.user._id] }),
    ]);
    expect([200, 201]).toContain(dm1.status);
    expect([200, 201]).toContain(dm2.status);
    expect(dm1.body.data.channel._id).toBe(dm2.body.data.channel._id);

    // Public org channel
    const pubChRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/channels`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ type: 'ORG_PUBLIC', name: 'general' });
    expect(pubChRes.status).toBe(201);
    const pubChId = pubChRes.body.data.channel._id;

    // Guest is blocked from reading or creating public org channels
    const guestReadPub = await request(app)
      .get(`/api/v1/orgs/${orgAId}/channels/${pubChId}/messages`)
      .set('Authorization', `Bearer ${guest.token}`);
    expect(guestReadPub.status).toBe(403);

    // Send 5 messages sequentially + test idempotent clientMessageId
    for (let i = 1; i <= 5; i++) {
      await request(app)
        .post(`/api/v1/orgs/${orgAId}/channels/${pubChId}/messages`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ content: `Message ${i}`, clientMessageId: `client-msg-${i}` });
    }

    const dupSend = await request(app)
      .post(`/api/v1/orgs/${orgAId}/channels/${pubChId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ content: 'Message 5', clientMessageId: 'client-msg-5' });
    expect(dupSend.status).toBe(200);
    expect(dupSend.body.data.idempotentReplay).toBe(true);

    // Cursor pagination: limit=2 returns [4, 5], next cursor returns [2, 3], then [1]
    const page1 = await request(app)
      .get(`/api/v1/orgs/${orgAId}/channels/${pubChId}/messages?limit=2`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(page1.body.data.messages.map((m) => m.content)).toEqual(['Message 4', 'Message 5']);
    expect(page1.body.meta.hasMore).toBe(true);

    const page2 = await request(app)
      .get(
        `/api/v1/orgs/${orgAId}/channels/${pubChId}/messages?limit=2&cursor=${page1.body.meta.nextCursor}`
      )
      .set('Authorization', `Bearer ${emp.token}`);
    expect(page2.body.data.messages.map((m) => m.content)).toEqual(['Message 2', 'Message 3']);
    expect(page2.body.meta.hasMore).toBe(true);

    const page3 = await request(app)
      .get(
        `/api/v1/orgs/${orgAId}/channels/${pubChId}/messages?limit=2&cursor=${page2.body.meta.nextCursor}`
      )
      .set('Authorization', `Bearer ${emp.token}`);
    expect(page3.body.data.messages.map((m) => m.content)).toEqual(['Message 1']);
    expect(page3.body.meta.hasMore).toBe(false);

    // Cross-tenant channel isolation
    const bobRead = await request(app)
      .get(`/api/v1/orgs/${orgBId}/channels/${pubChId}/messages`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobRead.status).toBe(404);
  });

  it('delivers real-time messages, reactions, edits, deletes, read receipts, multi-tab presence, and blocks socket room hijacking', async () => {
    const [alice, emp, bob] = await Promise.all([
      registerAndLogin(app, { name: 'Alice Socket', email: 'alice@s1.dev' }),
      registerAndLogin(app, { name: 'Eva Socket', email: 'eva@s1.dev' }),
      registerAndLogin(app, { name: 'Bob Outsider', email: 'bob@s2.dev' }),
    ]);

    const orgARes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Realtime Org', slug: 'realtime-org' });
    const orgAId = orgARes.body.data.organization._id;

    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: emp, role: 'EMPLOYEE' });

    const chRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/channels`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ type: 'ORG_PUBLIC', name: 'engineering' });
    const channelId = chRes.body.data.channel._id;

    // Unauthenticated socket rejected
    await expect(connectSocket(serverPort, 'invalid.jwt.token')).rejects.toThrow();

    const [aliceTab1, aliceTab2, evaSock, bobSock] = await Promise.all([
      connectSocket(serverPort, alice.token),
      connectSocket(serverPort, alice.token),
      connectSocket(serverPort, emp.token),
      connectSocket(serverPort, bob.token),
    ]);

    try {
      // Bob (Org B outsider) cannot join Org A workspace or channel rooms
      const bobWsAck = await emitAck(bobSock, 'workspace:join', { orgId: orgAId });
      expect(bobWsAck.ok).toBe(false);
      expect(bobWsAck.error.code).toBe('ORG_ACCESS_DENIED');

      const bobChAck = await emitAck(bobSock, 'channel:join', { orgId: orgAId, channelId });
      expect(bobChAck.ok).toBe(false);
      expect(bobChAck.error.code).toBe('ORG_ACCESS_DENIED');

      // Alice & Eva join workspace and channel
      await emitAck(evaSock, 'workspace:join', { orgId: orgAId });
      const presenceOnlinePromise = waitForEvent(evaSock, 'presence:update');
      const aliceJoinAck = await emitAck(aliceTab1, 'workspace:join', { orgId: orgAId });
      expect(aliceJoinAck.ok).toBe(true);
      expect(aliceJoinAck.data.onlineUserIds).toContain(alice.user._id);
      expect(aliceJoinAck.data.onlineUserIds).toContain(emp.user._id);

      const presenceOnline = await presenceOnlinePromise;
      expect(presenceOnline).toMatchObject({ userId: alice.user._id, status: 'online' });

      // Alice opens a second tab
      await emitAck(aliceTab2, 'workspace:join', { orgId: orgAId });

      await Promise.all([
        emitAck(aliceTab1, 'channel:join', { orgId: orgAId, channelId }),
        emitAck(evaSock, 'channel:join', { orgId: orgAId, channelId }),
      ]);

      // Send message over Socket.IO -> Eva receives message:created
      const msgPromise = waitForEvent(evaSock, 'message:created');
      const sendAck = await emitAck(aliceTab1, 'message:send', {
        orgId: orgAId,
        channelId,
        clientMessageId: 'ws-msg-001',
        content: 'Hello real-time WorkSphere!',
      });
      expect(sendAck.ok).toBe(true);
      const createdEvt = await msgPromise;
      expect(createdEvt.message.content).toBe('Hello real-time WorkSphere!');
      const messageId = createdEvt.message._id;

      // Reaction
      const reactPromise = waitForEvent(aliceTab1, 'reaction:updated');
      await emitAck(evaSock, 'message:react', { orgId: orgAId, channelId, messageId, emoji: '👍' });
      const reacted = await reactPromise;
      expect(reacted.message.reactions[0]).toMatchObject({
        emoji: '👍',
        userIds: [emp.user._id],
      });

      // Edit
      const editPromise = waitForEvent(evaSock, 'message:updated');
      await emitAck(aliceTab1, 'message:edit', {
        orgId: orgAId,
        channelId,
        messageId,
        content: 'Hello edited WorkSphere!',
      });
      const edited = await editPromise;
      expect(edited.message.content).toBe('Hello edited WorkSphere!');
      expect(edited.message.editedAt).toBeTruthy();

      // Read receipt
      const readPromise = waitForEvent(aliceTab1, 'read:updated');
      await emitAck(evaSock, 'channel:read', {
        orgId: orgAId,
        channelId,
        lastReadMessageId: messageId,
      });
      const readEvt = await readPromise;
      expect(readEvt.userId).toBe(emp.user._id);
      expect(readEvt.lastReadMessageId).toBe(messageId);

      // Soft delete
      const deletePromise = waitForEvent(evaSock, 'message:deleted');
      await emitAck(aliceTab1, 'message:delete', { orgId: orgAId, channelId, messageId });
      const deletedEvt = await deletePromise;
      expect(deletedEvt.message.content).toBe('[Message deleted]');

      // Multi-tab presence: closing Tab 1 does NOT mark Alice offline; closing Tab 2 DOES
      let wentOfflineEarly = false;
      evaSock.on('presence:update', (evt) => {
        if (evt.userId === alice.user._id && evt.status === 'offline') {
          wentOfflineEarly = true;
        }
      });
      aliceTab1.disconnect();
      await new Promise((r) => setTimeout(r, 150));
      expect(wentOfflineEarly).toBe(false);

      const offlinePromise = waitForEvent(evaSock, 'presence:update');
      aliceTab2.disconnect();
      const offlineEvt = await offlinePromise;
      expect(offlineEvt).toMatchObject({ userId: alice.user._id, status: 'offline' });
    } finally {
      aliceTab1.disconnect();
      aliceTab2.disconnect();
      evaSock.disconnect();
      bobSock.disconnect();
    }
  });
});
