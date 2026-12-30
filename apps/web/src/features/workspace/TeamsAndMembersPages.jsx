import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trash2, UserPlus, Users, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { AlertBanner, EmptyState, useToastStore } from '../../components/ui/Feedback.jsx';
import { Input, Select, Textarea } from '../../components/ui/FormControls.jsx';
import { ConfirmDialog, Drawer, Modal } from '../../components/ui/Overlays.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { hasRolePermission, PERMISSIONS, ROLE_LABELS } from '../../lib/permissions.js';

export function TeamsPage() {
  const { orgId } = useParams();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const { orgInfo } = useOutletContext() || {};
  const myRole = orgInfo?.myRole;

  const canCreate = hasRolePermission(myRole, PERMISSIONS.TEAM_CREATE);
  const canManage = hasRolePermission(myRole, PERMISSIONS.TEAM_MANAGE);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', leadId: '' });
  const [createError, setCreateError] = useState('');

  const [selectedTeam, setSelectedTeam] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { data: teamsResp, isLoading } = useQuery({
    queryKey: ['teams', orgId, page, search],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) params.set('search', search.trim());
      const res = await apiClient.get(`/orgs/${orgId}/teams?${params.toString()}`);
      return res.data;
    },
  });

  const { data: members = [] } = useQuery({
    queryKey: ['members-picker', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/members?limit=100`);
      return res.data.data.members;
    },
  });

  const teams = teamsResp?.data?.teams || [];
  const meta = teamsResp?.meta || { page: 1, limit: 20, total: 0 };

  const createTeam = useMutation({
    mutationFn: async (payload) => {
      const res = await apiClient.post(`/orgs/${orgId}/teams`, payload);
      return res.data.data.team;
    },
    onSuccess: (team) => {
      setCreateOpen(false);
      setCreateError('');
      setForm({ name: '', description: '', leadId: '' });
      queryClient.invalidateQueries({ queryKey: ['teams', orgId] });
      pushToast({ type: 'success', message: `Team "${team.name}" created` });
    },
    onError: (err) => {
      setCreateError(err.response?.data?.error?.message || 'Unable to create team');
    },
  });

  const updateRoster = useMutation({
    mutationFn: async ({ teamId, payload }) => {
      const res = await apiClient.patch(`/orgs/${orgId}/teams/${teamId}/members`, payload);
      return res.data.data.team;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['teams', orgId] });
      setSelectedTeam((prev) => (prev ? { ...prev, ...updated } : null));
      pushToast({ type: 'success', message: 'Team roster updated' });
    },
    onError: (err) => {
      pushToast({ type: 'error', message: err.response?.data?.error?.message || 'Update denied' });
    },
  });

  const deleteTeam = useMutation({
    mutationFn: async (teamId) => {
      await apiClient.delete(`/orgs/${orgId}/teams/${teamId}`);
    },
    onSuccess: () => {
      setDeleteTarget(null);
      setSelectedTeam(null);
      queryClient.invalidateQueries({ queryKey: ['teams', orgId] });
      pushToast({ type: 'info', message: 'Team deleted' });
    },
  });

  const columns = [
    {
      key: 'name',
      header: 'Team',
      render: (row) => (
        <div>
          <p className="font-medium text-[var(--text-primary)]">{row.name}</p>
          {row.description && (
            <p className="text-[12px] text-[var(--text-muted)] truncate max-w-xs">
              {row.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'lead',
      header: 'Team Lead',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {row.leadId?.name || 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'members',
      header: 'Members',
      render: (row) => <Badge tone="neutral">{row.memberIds?.length || 0} members</Badge>,
    },
    {
      key: 'createdAt',
      header: 'Created',
      align: 'right',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-muted)]">
          {new Date(row.createdAt).toLocaleDateString()}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Teams"
        description="Group workspace members under team leads and assign them to projects."
        actions={
          canCreate ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New team
            </Button>
          ) : null
        }
      />

      <div className="relative max-w-xs">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          placeholder="Search teams..."
          className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] pl-8 pr-3 text-[13px] text-[var(--text-primary)]"
        />
      </div>

      <DataTable
        columns={columns}
        rows={teams}
        loading={isLoading}
        onRowClick={(row) => setSelectedTeam(row)}
        pagination={{
          page: meta.page,
          limit: meta.limit,
          total: meta.total,
          onPageChange: setPage,
        }}
        emptyState={
          <EmptyState
            icon={UsersRound}
            title="No teams yet"
            description="Organize engineering, product, or design groups to manage private project access cleanly."
            action={
              canCreate ? (
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" /> Create team
                </Button>
              ) : null
            }
          />
        }
      />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create team"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setCreateError('');
            createTeam.mutate({
              name: form.name.trim(),
              description: form.description.trim(),
              leadId: form.leadId || null,
            });
          }}
          className="space-y-4"
        >
          {createError && <AlertBanner tone="danger" message={createError} />}
          <Input
            label="Team name"
            required
            minLength={2}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Backend Platform"
          />
          <Textarea
            label="Description"
            rows={2}
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
          <Select
            label="Team lead"
            value={form.leadId}
            onChange={(e) => setForm((f) => ({ ...f, leadId: e.target.value }))}
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.userId?._id} value={m.userId?._id}>
                {m.userId?.name} ({m.role})
              </option>
            ))}
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createTeam.isPending}>
              Create team
            </Button>
          </div>
        </form>
      </Modal>

      <Drawer
        open={Boolean(selectedTeam)}
        onClose={() => setSelectedTeam(null)}
        title={selectedTeam?.name || 'Team roster'}
        subtitle="Manage team membership"
      >
        {selectedTeam && (
          <div className="space-y-6">
            <div className="space-y-2">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                Organization Members
              </h3>
              <p className="text-[12px] text-[var(--text-muted)]">
                Toggle members belonging to this team.
              </p>
              <div className="rounded-md border border-[var(--border)] divide-y divide-[var(--border)]">
                {members.map((m) => {
                  const uid = m.userId?._id;
                  const inTeam = (selectedTeam.memberIds || []).some(
                    (id) => String(id?._id || id) === String(uid)
                  );
                  return (
                    <div key={uid} className="flex items-center justify-between px-3 py-2.5 text-[13px]">
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">{m.userId?.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">{m.userId?.email}</p>
                      </div>
                      {canManage ? (
                        <Button
                          variant={inTeam ? 'secondary' : 'primary'}
                          size="sm"
                          onClick={() =>
                            updateRoster.mutate({
                              teamId: selectedTeam._id,
                              payload: inTeam ? { removeMemberIds: [uid] } : { addMemberIds: [uid] },
                            })
                          }
                        >
                          {inTeam ? 'Remove' : 'Add'}
                        </Button>
                      ) : (
                        <Badge tone={inTeam ? 'primary' : 'neutral'}>
                          {inTeam ? 'Member' : 'Not in team'}
                        </Badge>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {canCreate && (
              <div className="border-t border-[var(--border)] pt-4">
                <Button
                  variant="dangerOutline"
                  size="sm"
                  onClick={() => setDeleteTarget(selectedTeam)}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete team
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTeam.mutate(deleteTarget._id)}
        loading={deleteTeam.isPending}
        title="Delete team"
        message={`Delete "${deleteTarget?.name}"? Projects remain intact.`}
        confirmLabel="Delete team"
      />
    </div>
  );
}

export function MembersPage() {
  const { orgId } = useParams();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const { orgInfo } = useOutletContext() || {};
  const myRole = orgInfo?.myRole;

  const canInvite = hasRolePermission(myRole, PERMISSIONS.MEMBER_INVITE);
  const canEditRole = hasRolePermission(myRole, PERMISSIONS.ORG_UPDATE_SETTINGS);
  const canRemove = hasRolePermission(myRole, PERMISSIONS.MEMBER_REMOVE);

  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('EMPLOYEE');
  const [inviteError, setInviteError] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);

  const { data: membersResp, isLoading } = useQuery({
    queryKey: ['members', orgId, page, roleFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (roleFilter) params.set('role', roleFilter);
      const res = await apiClient.get(`/orgs/${orgId}/members?${params.toString()}`);
      return res.data;
    },
  });

  const { data: pendingInvitations = [], isLoading: invitesLoading } = useQuery({
    queryKey: ['invitations', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/invitations`);
      return res.data.data.invitations;
    },
    enabled: canInvite,
  });

  const members = membersResp?.data?.members || [];
  const meta = membersResp?.meta || { page: 1, limit: 20, total: 0 };

  const inviteMember = useMutation({
    mutationFn: async (payload) => {
      const res = await apiClient.post(`/orgs/${orgId}/invitations`, payload);
      return res.data.data.invitation;
    },
    onSuccess: (_inv, vars) => {
      setInviteOpen(false);
      setInviteEmail('');
      setInviteError('');
      queryClient.invalidateQueries({ queryKey: ['invitations', orgId] });
      pushToast({ type: 'success', message: `Invitation email sent to ${vars.email}` });
    },
    onError: (err) => {
      setInviteError(err.response?.data?.error?.message || 'Unable to send invitation');
    },
  });

  const revokeInvitation = useMutation({
    mutationFn: async (invitationId) => {
      await apiClient.delete(`/orgs/${orgId}/invitations/${invitationId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invitations', orgId] });
      pushToast({ type: 'info', message: 'Invitation revoked' });
    },
  });

  const changeRole = useMutation({
    mutationFn: async ({ userId, role }) => {
      await apiClient.patch(`/orgs/${orgId}/members/${userId}/role`, { role });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members', orgId] });
      pushToast({ type: 'success', message: 'Member role updated' });
    },
    onError: (err) => {
      pushToast({ type: 'error', message: err.response?.data?.error?.message || 'Role update denied' });
    },
  });

  const removeMember = useMutation({
    mutationFn: async (userId) => {
      await apiClient.delete(`/orgs/${orgId}/members/${userId}`);
    },
    onSuccess: () => {
      setRemoveTarget(null);
      queryClient.invalidateQueries({ queryKey: ['members', orgId] });
      pushToast({ type: 'info', message: 'Member removed from workspace' });
    },
    onError: (err) => {
      pushToast({ type: 'error', message: err.response?.data?.error?.message || 'Removal denied' });
      setRemoveTarget(null);
    },
  });

  const columns = [
    {
      key: 'member',
      header: 'Member',
      render: (row) => (
        <div>
          <p className="font-medium text-[var(--text-primary)]">{row.userId?.name}</p>
          <p className="text-[12px] text-[var(--text-muted)]">{row.userId?.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (row) =>
        canEditRole && row.role !== 'OWNER' ? (
          <select
            aria-label={`Role for ${row.userId?.email}`}
            value={row.role}
            onChange={(e) =>
              changeRole.mutate({ userId: row.userId._id, role: e.target.value })
            }
            className="h-8 rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px] text-[var(--text-primary)]"
          >
            <option value="ADMIN">Admin</option>
            <option value="PROJECT_MANAGER">Project Manager</option>
            <option value="TEAM_LEAD">Team Lead</option>
            <option value="EMPLOYEE">Employee</option>
            <option value="GUEST">Guest</option>
          </select>
        ) : (
          <Badge tone={row.role === 'OWNER' ? 'primary' : 'neutral'}>
            {ROLE_LABELS[row.role] || row.role}
          </Badge>
        ),
    },
    {
      key: 'joinedAt',
      header: 'Joined',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-muted)]">
          {new Date(row.joinedAt).toLocaleDateString()}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) =>
        canRemove && row.role !== 'OWNER' ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setRemoveTarget(row)}
            className="text-[var(--danger-text)]"
          >
            Remove
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Members"
        description="Manage organization directory, role-based access, and invitations."
        actions={
          canInvite ? (
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus className="h-4 w-4" /> Invite member
            </Button>
          ) : null
        }
      />

      <div className="flex items-center gap-2.5">
        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => {
            setPage(1);
            setRoleFilter(e.target.value);
          }}
          className="h-9 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--text-primary)]"
        >
          <option value="">All roles</option>
          <option value="OWNER">Owner</option>
          <option value="ADMIN">Admin</option>
          <option value="PROJECT_MANAGER">Project Manager</option>
          <option value="TEAM_LEAD">Team Lead</option>
          <option value="EMPLOYEE">Employee</option>
          <option value="GUEST">Guest</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        rows={members}
        loading={isLoading}
        pagination={{
          page: meta.page,
          limit: meta.limit,
          total: meta.total,
          onPageChange: setPage,
        }}
        emptyState={
          <EmptyState
            icon={Users}
            title="No members match this filter"
            description="Invite teammates to collaborate in this workspace."
          />
        }
      />

      {canInvite && (
        <section className="space-y-3 pt-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Pending Invitations
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Invitations expire automatically after 7 days.
            </p>
          </div>
          <DataTable
            columns={[
              {
                key: 'email',
                header: 'Invited Email',
                render: (row) => (
                  <span className="font-medium text-[var(--text-primary)]">{row.email}</span>
                ),
              },
              {
                key: 'role',
                header: 'Role',
                render: (row) => <Badge tone="neutral">{ROLE_LABELS[row.role] || row.role}</Badge>,
              },
              {
                key: 'expiresAt',
                header: 'Expires',
                render: (row) => (
                  <span className="text-[12px] text-[var(--text-muted)]">
                    {new Date(row.expiresAt).toLocaleDateString()}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: '',
                align: 'right',
                render: (row) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => revokeInvitation.mutate(row._id)}
                    className="text-[var(--danger-text)]"
                  >
                    Revoke
                  </Button>
                ),
              },
            ]}
            rows={pendingInvitations}
            loading={invitesLoading}
            emptyState={
              <EmptyState
                title="No pending invitations"
                description="All sent invitations have been accepted, declined, or revoked."
              />
            }
          />
        </section>
      )}

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite member"
        description="Send a role-scoped invitation bound to the recipient's email address."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setInviteError('');
            inviteMember.mutate({ email: inviteEmail.trim(), role: inviteRole });
          }}
          className="space-y-4"
        >
          {inviteError && <AlertBanner tone="danger" message={inviteError} />}
          <Input
            label="Email address"
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@company.com"
          />
          <Select
            label="Workspace role"
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value)}
          >
            <option value="ADMIN">Admin</option>
            <option value="PROJECT_MANAGER">Project Manager</option>
            <option value="TEAM_LEAD">Team Lead</option>
            <option value="EMPLOYEE">Employee</option>
            <option value="GUEST">Guest (assigned projects only)</option>
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={inviteMember.isPending}>
              Send invitation
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => removeMember.mutate(removeTarget.userId._id)}
        loading={removeMember.isPending}
        title="Remove member"
        message={`Remove ${removeTarget?.userId?.name} (${removeTarget?.userId?.email}) from this organization? Access is revoked immediately.`}
        confirmLabel="Remove member"
      />
    </div>
  );
}
