import { useQuery } from '@tanstack/react-query';
import { ArrowRight, FolderKanban, Settings, Users, UsersRound } from 'lucide-react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { EmptyState } from '../../components/ui/Feedback.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { hasRolePermission, PERMISSIONS, ROLE_LABELS } from '../../lib/permissions.js';

const STATUS_TONE = {
  ACTIVE: 'success',
  PLANNING: 'info',
  ON_HOLD: 'warning',
  COMPLETED: 'primary',
  ARCHIVED: 'neutral',
};

export function WorkspaceOverviewPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const { orgInfo } = useOutletContext() || {};
  const myRole = orgInfo?.myRole;

  const canReadDirectory = hasRolePermission(myRole, PERMISSIONS.MEMBER_READ_DIRECTORY);
  const canUpdateSettings = hasRolePermission(myRole, PERMISSIONS.ORG_UPDATE_SETTINGS);

  const { data: projectsData, isLoading: projectsLoading } = useQuery({
    queryKey: ['projects-overview', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/projects?limit=5`);
      return res.data;
    },
  });

  const { data: teamsData } = useQuery({
    queryKey: ['teams-count', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/teams?limit=1`);
      return res.data;
    },
    enabled: canReadDirectory,
  });

  const { data: membersData } = useQuery({
    queryKey: ['members-count', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/members?limit=1`);
      return res.data;
    },
    enabled: canReadDirectory,
  });

  const projects = projectsData?.data?.projects || [];
  const totalProjects = projectsData?.meta?.total ?? projects.length;
  const totalTeams = teamsData?.meta?.total;
  const totalMembers = membersData?.meta?.total;

  const columns = [
    {
      key: 'key',
      header: 'Key',
      render: (row) => (
        <span className="font-mono text-[12px] font-medium text-[var(--primary-text)]">
          {row.key}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Project',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-medium text-[var(--text-primary)] truncate">{row.name}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Badge tone={STATUS_TONE[row.status] || 'neutral'}>{row.status}</Badge>,
    },
    {
      key: 'visibility',
      header: 'Visibility',
      render: (row) => <span className="text-[12px] text-[var(--text-secondary)]">{row.visibility}</span>,
    },
    {
      key: 'updatedAt',
      header: 'Updated',
      align: 'right',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-muted)]">
          {new Date(row.updatedAt).toLocaleDateString()}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={orgInfo?.organization?.name || 'Workspace Overview'}
        description="Operational summary for your current organization scope."
        actions={
          <>
            {canUpdateSettings && (
              <Link to={`/orgs/${orgId}/settings`}>
                <Button variant="secondary" size="sm">
                  <Settings className="h-3.5 w-3.5" /> Settings
                </Button>
              </Link>
            )}
            <Link to={`/orgs/${orgId}/projects`}>
              <Button variant="primary" size="sm">
                Open Projects <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </>
        }
      />

      {/* Compact single-surface KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <div className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span>Accessible Projects</span>
            <FolderKanban className="h-3.5 w-3.5" />
          </div>
          <p className="text-[22px] font-semibold text-[var(--text-primary)]">{totalProjects}</p>
        </div>

        <div className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span>Teams</span>
            <UsersRound className="h-3.5 w-3.5" />
          </div>
          <p className="text-[22px] font-semibold text-[var(--text-primary)]">
            {canReadDirectory ? (totalTeams ?? '—') : 'Restricted'}
          </p>
        </div>

        <div className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span>Active Members</span>
            <Users className="h-3.5 w-3.5" />
          </div>
          <p className="text-[22px] font-semibold text-[var(--text-primary)]">
            {canReadDirectory ? (totalMembers ?? '—') : 'Restricted'}
          </p>
        </div>

        <div className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span>Your Access Role</span>
          </div>
          <p className="text-[16px] font-semibold text-[var(--text-primary)] pt-1">
            {ROLE_LABELS[myRole] || myRole || '—'}
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">Recent Projects</h2>
          <Link
            to={`/orgs/${orgId}/projects`}
            className="text-[12px] font-medium text-[var(--primary)] hover:underline"
          >
            View all
          </Link>
        </div>

        <DataTable
          columns={columns}
          rows={projects}
          loading={projectsLoading}
          onRowClick={(row) => navigate(`/orgs/${orgId}/projects/${row._id}`)}
          emptyState={
            <EmptyState
              icon={FolderKanban}
              title="No accessible projects"
              description="Create a project or ask an admin to assign you to one."
              action={
                <Link to={`/orgs/${orgId}/projects`}>
                  <Button size="sm">Go to Projects</Button>
                </Link>
              }
            />
          }
        />
      </section>
    </div>
  );
}
