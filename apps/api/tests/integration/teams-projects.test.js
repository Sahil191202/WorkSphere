import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/core/database/mongoose.js';
import { SessionModel } from '../../src/modules/auth/session.model.js';
import { ProjectModel } from '../../src/modules/projects/project.model.js';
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

describe('Module 3 & 4: Teams, Projects & Resource Isolation Tests', () => {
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
    const isolatedUri = env.MONGO_URI.replace('/worksphere_test', '/worksphere_test_work');
    await connectDatabase(isolatedUri);
    await Promise.all([
      UserModel.syncIndexes(),
      SessionModel.syncIndexes(),
      OrganizationModel.syncIndexes(),
      MembershipModel.syncIndexes(),
      InvitationModel.syncIndexes(),
      TeamModel.syncIndexes(),
      ProjectModel.syncIndexes(),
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
    ]);
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('enforces team creation, Team Lead scoping, and blocks cross-org member linking', async () => {
    const [alice, lead, emp, guest, bob] = await Promise.all([
      registerAndLogin(app, { name: 'Alice Owner', email: 'alice@a.dev' }),
      registerAndLogin(app, { name: 'Leo Lead', email: 'leo@a.dev' }),
      registerAndLogin(app, { name: 'Eva Employee', email: 'eva@a.dev' }),
      registerAndLogin(app, { name: 'Gus Guest', email: 'gus@a.dev' }),
      registerAndLogin(app, { name: 'Bob OrgB', email: 'bob@b.dev' }),
    ]);

    const orgARes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Org A', slug: 'org-a-teams' });
    const orgAId = orgARes.body.data.organization._id;

    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: lead, role: 'TEAM_LEAD' });
    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: emp, role: 'EMPLOYEE' });
    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: guest, role: 'GUEST' });

    // Org B owner cannot be added to Org A's team
    const crossOrgMemberRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/teams`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Backend', memberIds: [bob.user._id] });
    expect(crossOrgMemberRes.status).toBe(400);
    expect(crossOrgMemberRes.body.error.code).toBe('INVALID_ORG_MEMBERS');

    // Create Team Alpha (lead = Leo) and Team Beta (no lead)
    const teamAlphaRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/teams`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Alpha', leadId: lead.user._id });
    expect(teamAlphaRes.status).toBe(201);
    const alphaId = teamAlphaRes.body.data.team._id;

    const teamBetaRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/teams`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Beta' });
    const betaId = teamBetaRes.body.data.team._id;

    // Leo (TEAM_LEAD) can add Eva to Alpha, but CANNOT manage Beta
    const addAlpha = await request(app)
      .patch(`/api/v1/orgs/${orgAId}/teams/${alphaId}/members`)
      .set('Authorization', `Bearer ${lead.token}`)
      .send({ addMemberIds: [emp.user._id] });
    expect(addAlpha.status).toBe(200);
    expect(addAlpha.body.data.team.memberIds).toHaveLength(2);

    const editBeta = await request(app)
      .patch(`/api/v1/orgs/${orgAId}/teams/${betaId}`)
      .set('Authorization', `Bearer ${lead.token}`)
      .send({ name: 'Hijacked Beta' });
    expect(editBeta.status).toBe(403);
    expect(editBeta.body.error.code).toBe('TEAM_SCOPE_DENIED');

    // GUEST cannot view org teams directory
    const guestTeams = await request(app)
      .get(`/api/v1/orgs/${orgAId}/teams`)
      .set('Authorization', `Bearer ${guest.token}`);
    expect(guestTeams.status).toBe(403);
  });

  it('enforces project visibility (PUBLIC, PRIVATE, GUEST), optimistic locking, and cross-tenant isolation', async () => {
    const [alice, pm, empTeam, empOther, guest, bob] = await Promise.all([
      registerAndLogin(app, { name: 'Alice Owner', email: 'alice@a.dev' }),
      registerAndLogin(app, { name: 'Pat PM', email: 'pat@a.dev' }),
      registerAndLogin(app, { name: 'Eva Team', email: 'eva@a.dev' }),
      registerAndLogin(app, { name: 'Owen Other', email: 'owen@a.dev' }),
      registerAndLogin(app, { name: 'Gus Guest', email: 'gus@a.dev' }),
      registerAndLogin(app, { name: 'Bob OrgB', email: 'bob@b.dev' }),
    ]);

    const orgARes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Org A', slug: 'org-a-proj' });
    const orgAId = orgARes.body.data.organization._id;

    const orgBRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ name: 'Org B', slug: 'org-b-proj' });
    const orgBId = orgBRes.body.data.organization._id;

    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: pm, role: 'PROJECT_MANAGER' });
    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: empTeam, role: 'EMPLOYEE' });
    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: empOther, role: 'EMPLOYEE' });
    await addOrgMember({ ownerToken: alice.token, orgId: orgAId, user: guest, role: 'GUEST' });

    const teamRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/teams`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Core Team', memberIds: [empTeam.user._id] });
    const coreTeamId = teamRes.body.data.team._id;

    // 1. Public project created by Alice
    const pubRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/projects`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Public Portal', key: 'PUB', visibility: 'PUBLIC' });
    expect(pubRes.status).toBe(201);
    const pubId = pubRes.body.data.project._id;

    // 2. Private project assigned to Core Team (Eva is in Core Team; Owen is not)
    const privRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/projects`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        name: 'Secret Roadmap',
        key: 'SEC',
        visibility: 'PRIVATE',
        teamIds: [coreTeamId],
      });
    const privId = privRes.body.data.project._id;

    // 3. Guest-assigned project
    const gstRes = await request(app)
      .post(`/api/v1/orgs/${orgAId}/projects`)
      .set('Authorization', `Bearer ${pm.token}`)
      .send({
        name: 'Client Portal',
        key: 'CLI',
        visibility: 'PRIVATE',
        memberIds: [guest.user._id],
      });
    const gstId = gstRes.body.data.project._id;

    // Org B project
    const orgBProjRes = await request(app)
      .post(`/api/v1/orgs/${orgBId}/projects`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ name: 'Beta Secret', key: 'BETA', visibility: 'PUBLIC' });
    const orgBProjId = orgBProjRes.body.data.project._id;

    // Owen (regular Employee not in Core Team) sees ONLY PUB
    const owenList = await request(app)
      .get(`/api/v1/orgs/${orgAId}/projects`)
      .set('Authorization', `Bearer ${empOther.token}`);
    expect(owenList.status).toBe(200);
    expect(owenList.body.data.projects.map((p) => p.key)).toEqual(['PUB']);

    const owenPriv = await request(app)
      .get(`/api/v1/orgs/${orgAId}/projects/${privId}`)
      .set('Authorization', `Bearer ${empOther.token}`);
    expect(owenPriv.status).toBe(403);

    // Eva (Employee in Core Team) sees PUB and SEC via team membership
    const evaList = await request(app)
      .get(`/api/v1/orgs/${orgAId}/projects`)
      .set('Authorization', `Bearer ${empTeam.token}`);
    expect(evaList.body.data.projects.map((p) => p.key).sort()).toEqual(['PUB', 'SEC']);

    // Guest sees ONLY CLI (never PUB or SEC)
    const guestList = await request(app)
      .get(`/api/v1/orgs/${orgAId}/projects`)
      .set('Authorization', `Bearer ${guest.token}`);
    expect(guestList.body.data.projects.map((p) => p.key)).toEqual(['CLI']);

    const guestPub = await request(app)
      .get(`/api/v1/orgs/${orgAId}/projects/${pubId}`)
      .set('Authorization', `Bearer ${guest.token}`);
    expect(guestPub.status).toBe(403);

    // PM cannot manage Alice's PUB project (not assigned manager/member), CAN manage CLI
    const pmUnassignedUpdate = await request(app)
      .patch(`/api/v1/orgs/${orgAId}/projects/${pubId}`)
      .set('Authorization', `Bearer ${pm.token}`)
      .send({ name: 'PM Takeover' });
    expect(pmUnassignedUpdate.status).toBe(403);

    // Optimistic locking on CLI (version 1 -> 2, stale version 1 -> 409)
    const v1Update = await request(app)
      .patch(`/api/v1/orgs/${orgAId}/projects/${gstId}`)
      .set('Authorization', `Bearer ${pm.token}`)
      .send({ name: 'Client Portal v2', version: 1 });
    expect(v1Update.status).toBe(200);
    expect(v1Update.body.data.project.version).toBe(2);

    const staleUpdate = await request(app)
      .patch(`/api/v1/orgs/${orgAId}/projects/${gstId}`)
      .set('Authorization', `Bearer ${pm.token}`)
      .send({ name: 'Stale Overwrite', version: 1 });
    expect(staleUpdate.status).toBe(409);
    expect(staleUpdate.body.error.code).toBe('CONFLICT_STALE_VERSION');
    expect(staleUpdate.body.error.details.currentVersion).toBe(2);

    // Cross-tenant IDOR: Alice queries Org A route with Org B's projectId -> 404 (no existence leak)
    const idorRead = await request(app)
      .get(`/api/v1/orgs/${orgAId}/projects/${orgBProjId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(idorRead.status).toBe(404);
    expect(idorRead.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
