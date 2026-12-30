import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/core/database/mongoose.js';
import { SessionModel } from '../../src/modules/auth/session.model.js';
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

describe('Module 2: Multi-Tenancy, RBAC & Cross-Tenant Isolation Tests', () => {
  const sentInvites = [];
  const fakeMailer = {
    async sendOrganizationInvitation(payload) {
      sentInvites.push(payload);
    },
  };

  const tenantService = createTenantService({ mailer: fakeMailer });
  const app = createApp({ tenantService });

  beforeAll(async () => {
    const isolatedUri = env.MONGO_URI.replace('/worksphere_test', '/worksphere_test_tenants');
    await connectDatabase(isolatedUri);
    await Promise.all([
      UserModel.syncIndexes(),
      SessionModel.syncIndexes(),
      OrganizationModel.syncIndexes(),
      MembershipModel.syncIndexes(),
      InvitationModel.syncIndexes(),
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
    ]);
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('creates organizations transactionally, lists user workspaces, and enforces slug uniqueness', async () => {
    const alice = await registerAndLogin(app, {
      name: 'Alice Owner',
      email: 'alice@acme.dev',
    });

    const createRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Acme Corp', slug: 'acme-corp' });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.organization.slug).toBe('acme-corp');
    expect(createRes.body.data.membership.role).toBe('OWNER');

    // Duplicate explicit slug fails with 409
    const dupRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Acme Clone', slug: 'acme-corp' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('ORG_SLUG_TAKEN');

    // Workspace switcher lists Acme Corp for Alice
    const listRes = await request(app)
      .get('/api/v1/users/me/organizations')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.organizations).toHaveLength(1);
    expect(listRes.body.data.organizations[0].organization.slug).toBe('acme-corp');
    expect(listRes.body.data.organizations[0].role).toBe('OWNER');
  });

  it('enforces invitation email binding, PBAC permissions, and owner invariants', async () => {
    const alice = await registerAndLogin(app, { name: 'Alice', email: 'alice@acme.dev' });
    const bob = await registerAndLogin(app, { name: 'Bob Outsider', email: 'bob@beta.dev' });
    const charlie = await registerAndLogin(app, { name: 'Charlie Guest', email: 'charlie@ext.dev' });

    const orgRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Acme Corp', slug: 'acme-rbac' });
    const orgId = orgRes.body.data.organization._id;

    // Alice invites Charlie as GUEST
    const inviteRes = await request(app)
      .post(`/api/v1/orgs/${orgId}/invitations`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: 'charlie@ext.dev', role: 'GUEST' });
    expect(inviteRes.status).toBe(201);
    expect(sentInvites).toHaveLength(1);

    const listInvitesRes = await request(app)
      .get(`/api/v1/orgs/${orgId}/invitations`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(listInvitesRes.status).toBe(200);
    expect(listInvitesRes.body.data.invitations).toHaveLength(1);
    expect(listInvitesRes.body.data.invitations[0].email).toBe('charlie@ext.dev');

    const inviteToken = sentInvites[0].token;

    // Bob cannot hijack Charlie's invitation token
    const hijackRes = await request(app)
      .post('/api/v1/orgs/invitations/accept')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ token: inviteToken });
    expect(hijackRes.status).toBe(403);
    expect(hijackRes.body.error.code).toBe('INVITATION_EMAIL_MISMATCH');

    // Charlie accepts invitation
    const acceptRes = await request(app)
      .post('/api/v1/orgs/invitations/accept')
      .set('Authorization', `Bearer ${charlie.token}`)
      .send({ token: inviteToken });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.membership.role).toBe('GUEST');

    // GUEST cannot view org member directory or invite others
    const guestDirRes = await request(app)
      .get(`/api/v1/orgs/${orgId}/members`)
      .set('Authorization', `Bearer ${charlie.token}`);
    expect(guestDirRes.status).toBe(403);
    expect(guestDirRes.body.error.code).toBe('INSUFFICIENT_PERMISSIONS');

    // Alice promotes Charlie to ADMIN
    const promoteRes = await request(app)
      .patch(`/api/v1/orgs/${orgId}/members/${charlie.user._id}/role`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ role: 'ADMIN' });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.data.membership.role).toBe('ADMIN');

    // Admin Charlie CAN read directory, CANNOT modify Owner role or delete org
    const adminDirRes = await request(app)
      .get(`/api/v1/orgs/${orgId}/members`)
      .set('Authorization', `Bearer ${charlie.token}`);
    expect(adminDirRes.status).toBe(200);
    expect(adminDirRes.body.data.members).toHaveLength(2);

    const demoteOwnerRes = await request(app)
      .patch(`/api/v1/orgs/${orgId}/members/${alice.user._id}/role`)
      .set('Authorization', `Bearer ${charlie.token}`)
      .send({ role: 'EMPLOYEE' });
    expect(demoteOwnerRes.status).toBe(403);

    const adminDeleteOrgRes = await request(app)
      .delete(`/api/v1/orgs/${orgId}`)
      .set('Authorization', `Bearer ${charlie.token}`);
    expect(adminDeleteOrgRes.status).toBe(403);

    // Alice removes Charlie -> Charlie loses org access immediately
    const removeRes = await request(app)
      .delete(`/api/v1/orgs/${orgId}/members/${charlie.user._id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(removeRes.status).toBe(200);

    const charlieAfterRemoval = await request(app)
      .get(`/api/v1/orgs/${orgId}`)
      .set('Authorization', `Bearer ${charlie.token}`);
    expect(charlieAfterRemoval.status).toBe(403);
    expect(charlieAfterRemoval.body.error.code).toBe('ORG_ACCESS_DENIED');
  });

  it('strictly isolates Organization A and Organization B from cross-tenant access and spoofing', async () => {
    const alice = await registerAndLogin(app, { name: 'Alice OrgA', email: 'alice@orga.dev' });
    const bob = await registerAndLogin(app, { name: 'Bob OrgB', email: 'bob@orgb.dev' });

    const orgARes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Org Alpha', slug: 'org-alpha' });
    const orgAId = orgARes.body.data.organization._id;

    const orgBRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ name: 'Org Beta', slug: 'org-beta' });
    const orgBId = orgBRes.body.data.organization._id;

    // Alice (Owner of Org A) attempts every cross-tenant action on Org B -> all must fail with 403
    const attempts = [
      request(app).get(`/api/v1/orgs/${orgBId}`).set('Authorization', `Bearer ${alice.token}`),
      request(app)
        .patch(`/api/v1/orgs/${orgBId}`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ name: 'Hacked Beta' }),
      request(app)
        .delete(`/api/v1/orgs/${orgBId}`)
        .set('Authorization', `Bearer ${alice.token}`),
      request(app)
        .get(`/api/v1/orgs/${orgBId}/members`)
        .set('Authorization', `Bearer ${alice.token}`),
      request(app)
        .post(`/api/v1/orgs/${orgBId}/invitations`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ email: 'attacker@evil.dev', role: 'ADMIN' }),
      request(app)
        .delete(`/api/v1/orgs/${orgBId}/members/${bob.user._id}`)
        .set('Authorization', `Bearer ${alice.token}`),
    ];

    const responses = await Promise.all(attempts);
    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ORG_ACCESS_DENIED');
    }

    // Payload spoofing: Alice includes Org B's ID in request body on Org A route -> Org B stays untouched
    await request(app)
      .post(`/api/v1/orgs/${orgAId}/invitations`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ email: 'dev@orga.dev', role: 'EMPLOYEE', organizationId: orgBId });

    const orgBMembers = await request(app)
      .get(`/api/v1/orgs/${orgBId}/members`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(orgBMembers.status).toBe(200);
    expect(orgBMembers.body.data.members).toHaveLength(1);
    expect(orgBMembers.body.data.members[0].userId.email).toBe('bob@orgb.dev');

    const orgBInvitesInDb = await InvitationModel.find({ organizationId: orgBId });
    expect(orgBInvitesInDb).toHaveLength(0);
  });
});
