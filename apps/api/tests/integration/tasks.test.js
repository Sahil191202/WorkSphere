import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/core/database/mongoose.js';
import { SessionModel } from '../../src/modules/auth/session.model.js';
import { ProjectModel } from '../../src/modules/projects/project.model.js';
import { CommentModel } from '../../src/modules/tasks/comment.model.js';
import { TaskModel } from '../../src/modules/tasks/task.model.js';
import { TeamModel } from '../../src/modules/teams/team.model.js';
import { InvitationModel } from '../../src/modules/tenants/invitation.model.js';
import { MembershipModel } from '../../src/modules/tenants/membership.model.js';
import { OrganizationModel } from '../../src/modules/tenants/organization.model.js';
import { createTenantService } from '../../src/modules/tenants/tenant.service.js';
import { UserModel } from '../../src/modules/users/user.model.js';

async function registerAndLogin(app, { name, email, password = 'StrongPassword123!' }) {
  await request(app).post('/api/v1/auth/register').send({ name, email, password });
  const loginRes = await request(app).post('/api/v1/auth/login').send({ email, password });
  return {
    user: loginRes.body.data.user,
    token: loginRes.body.data.accessToken,
  };
}

describe('Module 5: Tasks, Comments, Optimistic Locking & Idempotency Tests', () => {
  const sentInvites = [];
  const tenantService = createTenantService({
    mailer: {
      async sendOrganizationInvitation(payload) {
        sentInvites.push(payload);
      },
    },
  });
  const app = createApp({ tenantService });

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
    const isolatedUri = env.MONGO_URI.replace('/worksphere_test', '/worksphere_test_tasks');
    await connectDatabase(isolatedUri);
    await Promise.all([
      UserModel.syncIndexes(),
      SessionModel.syncIndexes(),
      OrganizationModel.syncIndexes(),
      MembershipModel.syncIndexes(),
      InvitationModel.syncIndexes(),
      TeamModel.syncIndexes(),
      ProjectModel.syncIndexes(),
      TaskModel.syncIndexes(),
      CommentModel.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    sentInvites.length = 0;
    await Promise.all([
      UserModel.deleteMany({}),
      SessionModel.deleteMany({}),
      OrganizationModel.deleteMany({}),
      MembershipModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      InvitationModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      TeamModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      ProjectModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      TaskModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
      CommentModel.deleteMany({}).setOptions({ bypassTenantGuard: true }),
    ]);
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('creates sequential task keys idempotently, supports subtasks, and enforces optimistic locking under concurrent updates', async () => {
    const [alice, emp] = await Promise.all([
      registerAndLogin(app, { name: 'Alice Owner', email: 'alice@t.dev' }),
      registerAndLogin(app, { name: 'Eva Dev', email: 'eva@t.dev' }),
    ]);

    const orgRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Task Org', slug: 'task-org' });
    const orgId = orgRes.body.data.organization._id;

    await addOrgMember({ ownerToken: alice.token, orgId, user: emp, role: 'EMPLOYEE' });

    const projRes = await request(app)
      .post(`/api/v1/orgs/${orgId}/projects`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Engineering', key: 'ENG', visibility: 'PUBLIC' });
    const projectId = projRes.body.data.project._id;

    // 1. Idempotent task creation
    const idemKey = 'create-task-idem-001';
    const firstCreate = await request(app)
      .post(`/api/v1/orgs/${orgId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${alice.token}`)
      .set('Idempotency-Key', idemKey)
      .send({ title: 'Setup Redis Adapter', assigneeIds: [emp.user._id], priority: 'HIGH' });

    expect(firstCreate.status).toBe(201);
    expect(firstCreate.body.data.task.taskKey).toBe('ENG-1');
    expect(firstCreate.body.data.idempotentReplay).toBe(false);

    const retryCreate = await request(app)
      .post(`/api/v1/orgs/${orgId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${alice.token}`)
      .set('Idempotency-Key', idemKey)
      .send({ title: 'Setup Redis Adapter', assigneeIds: [emp.user._id], priority: 'HIGH' });

    expect(retryCreate.status).toBe(200);
    expect(retryCreate.body.data.task.taskKey).toBe('ENG-1');
    expect(retryCreate.body.data.idempotentReplay).toBe(true);

    const parentTaskId = firstCreate.body.data.task._id;

    // 2. Subtask creation & max-depth guard
    const subRes = await request(app)
      .post(`/api/v1/orgs/${orgId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ title: 'Install ioredis', parentTaskId });

    expect(subRes.status).toBe(201);
    expect(subRes.body.data.task.taskKey).toBe('ENG-2');

    const nestedSubRes = await request(app)
      .post(`/api/v1/orgs/${orgId}/projects/${projectId}/tasks`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ title: 'Too Deep', parentTaskId: subRes.body.data.task._id });
    expect(nestedSubRes.status).toBe(400);
    expect(nestedSubRes.body.error.code).toBe('MAX_SUBTASK_DEPTH');

    // 3. Concurrent optimistic locking race: Alice and Eva both hold version: 1
    const [resA, resB] = await Promise.all([
      request(app)
        .patch(`/api/v1/orgs/${orgId}/tasks/${parentTaskId}`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ status: 'IN_PROGRESS', version: 1 }),
      request(app)
        .patch(`/api/v1/orgs/${orgId}/tasks/${parentTaskId}`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({ priority: 'URGENT', version: 1 }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 409]);

    const winner = resA.status === 200 ? resA : resB;
    const loser = resA.status === 409 ? resA : resB;
    expect(winner.body.data.task.version).toBe(2);
    expect(loser.body.error.code).toBe('CONFLICT_STALE_VERSION');
    expect(loser.body.error.details.currentVersion).toBe(2);
  });

  it('supports bulk updates, transactional comments, employee delete limits, and cross-tenant/guest scoping', async () => {
    const [alice, emp, guest, bob] = await Promise.all([
      registerAndLogin(app, { name: 'Alice Owner', email: 'alice@t2.dev' }),
      registerAndLogin(app, { name: 'Eva Dev', email: 'eva@t2.dev' }),
      registerAndLogin(app, { name: 'Gus Guest', email: 'gus@t2.dev' }),
      registerAndLogin(app, { name: 'Bob OrgB', email: 'bob@b2.dev' }),
    ]);

    const [orgARes, orgBRes] = await Promise.all([
      request(app)
        .post('/api/v1/orgs')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ name: 'Org A', slug: 'org-a-tasks' }),
      request(app)
        .post('/api/v1/orgs')
        .set('Authorization', `Bearer ${bob.token}`)
        .send({ name: 'Org B', slug: 'org-b-tasks' }),
    ]);
    const orgAId = orgARes.body.data.organization._id;
    const orgBId = orgBRes.body.data.organization._id;

    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: emp, role: 'EMPLOYEE' });
    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: guest, role: 'GUEST' });

    const [projPubRes, projGuestRes] = await Promise.all([
      request(app)
        .post(`/api/v1/orgs/${orgAId}/projects`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ name: 'Internal', key: 'INT', visibility: 'PUBLIC' }),
      request(app)
        .post(`/api/v1/orgs/${orgAId}/projects`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ name: 'GuestProj', key: 'GST', visibility: 'PRIVATE', memberIds: [guest.user._id] }),
    ]);
    const intProjectId = projPubRes.body.data.project._id;
    const gstProjectId = projGuestRes.body.data.project._id;

    // Create two tasks by Alice and one by Eva
    const [t1Res, t2Res, tEmpRes] = await Promise.all([
      request(app)
        .post(`/api/v1/orgs/${orgAId}/projects/${intProjectId}/tasks`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ title: 'Alice Task 1' }),
      request(app)
        .post(`/api/v1/orgs/${orgAId}/projects/${intProjectId}/tasks`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ title: 'Alice Task 2' }),
      request(app)
        .post(`/api/v1/orgs/${orgAId}/projects/${intProjectId}/tasks`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({ title: 'Eva Task' }),
    ]);

    const t1Id = t1Res.body.data.task._id;
    const t2Id = t2Res.body.data.task._id;
    const tEmpId = tEmpRes.body.data.task._id;

    // Bulk update by Alice (OWNER)
    const bulkRes = await request(app)
      .patch(`/api/v1/orgs/${orgAId}/tasks/bulk`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ taskIds: [t1Id, t2Id], status: 'DONE', priority: 'HIGH' });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.data.updatedCount).toBe(2);

    // Comments increment & decrement commentCount transactionally
    const commentRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/tasks/${t1Id}/comments`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ body: 'Looks ready for QA!' });
    expect(commentRes.status).toBe(201);
    const commentId = commentRes.body.data.comment._id;

    const afterComment = await request(app)
      .get(`/api/v1/orgs/${orgAId}/tasks/${t1Id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(afterComment.body.data.task.commentCount).toBe(1);

    await request(app)
      .delete(`/api/v1/orgs/${orgAId}/tasks/${t1Id}/comments/${commentId}`)
      .set('Authorization', `Bearer ${emp.token}`);

    const afterDeleteComment = await request(app)
      .get(`/api/v1/orgs/${orgAId}/tasks/${t1Id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(afterDeleteComment.body.data.task.commentCount).toBe(0);

    // Employee CANNOT delete Alice's task, CAN delete own task
    const empDeleteAlice = await request(app)
      .delete(`/api/v1/orgs/${orgAId}/tasks/${t1Id}`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(empDeleteAlice.status).toBe(403);
    expect(empDeleteAlice.body.error.code).toBe('TASK_DELETE_DENIED');

    const empDeleteOwn = await request(app)
      .delete(`/api/v1/orgs/${orgAId}/tasks/${tEmpId}`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(empDeleteOwn.status).toBe(200);

    // Guest CANNOT access or comment on Internal project task, CAN create task in GuestProj
    const guestReadInt = await request(app)
      .get(`/api/v1/orgs/${orgAId}/tasks/${t1Id}`)
      .set('Authorization', `Bearer ${guest.token}`);
    expect(guestReadInt.status).toBe(403);

    const guestCreateOwn = await request(app)
      .post(`/api/v1/orgs/${orgAId}/projects/${gstProjectId}/tasks`)
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ title: 'Guest Feedback Item' });
    expect(guestCreateOwn.status).toBe(201);

    // Cross-tenant IDOR: Bob querying Org B route with Org A's taskId -> 404
    const crossTenantTask = await request(app)
      .get(`/api/v1/orgs/${orgBId}/tasks/${t1Id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(crossTenantTask.status).toBe(404);
    expect(crossTenantTask.body.error.code).toBe('TASK_NOT_FOUND');
  });
});
