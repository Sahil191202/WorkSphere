import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, FolderKanban, Globe, Lock, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { AlertBanner, EmptyState, useToastStore } from '../../components/ui/Feedback.jsx';
import { Input, Select, Textarea } from '../../components/ui/FormControls.jsx';
import { ConfirmDialog, Drawer, Modal } from '../../components/ui/Overlays.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { hasRolePermission, PERMISSIONS } from '../../lib/permissions.js';

const STATUS_TONE = {
  ACTIVE: 'success',
  PLANNING: 'info',
  ON_HOLD: 'warning',
  COMPLETED: 'primary',
  ARCHIVED: 'neutral',
};

const PRIORITY_TONE = {
  CRITICAL: 'danger',
  HIGH: 'warning',
  MEDIUM: 'info',
  LOW: 'neutral',
};

export function ProjectsPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const { orgInfo } = useOutletContext() || {};
  const myRole = orgInfo?.myRole;

  const canCreate = hasRolePermission(myRole, PERMISSIONS.PROJECT_CREATE);
  const canUpdate = hasRolePermission(myRole, PERMISSIONS.PROJECT_UPDATE);
  const canArchive = hasRolePermission(myRole, PERMISSIONS.PROJECT_ARCHIVE);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState('');

  useEffect(() => {
    const urlSearch = searchParams.get('search') || '';
    setSearch(urlSearch);
  }, [searchParams]);

  // Create Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    key: '',
    description: '',
    visibility: 'PUBLIC',
    priority: 'MEDIUM',
    deadline: '',
  });
  const [createError, setCreateError] = useState('');

  // Settings Drawer state
  const [editingProject, setEditingProject] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [editError, setEditError] = useState('');
  const [archiveTarget, setArchiveTarget] = useState(null);

  const { data: projectsResponse, isLoading } = useQuery({
    queryKey: ['projects', orgId, page, search, statusFilter, priorityFilter, visibilityFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      if (visibilityFilter) params.set('visibility', visibilityFilter);
      const res = await apiClient.get(`/orgs/${orgId}/projects?${params.toString()}`);
      return res.data;
    },
  });

  const projects = projectsResponse?.data?.projects || [];
  const meta = projectsResponse?.meta || { page: 1, limit: 20, total: 0 };

  const createProject = useMutation({
    mutationFn: async (payload) => {
      const res = await apiClient.post(`/orgs/${orgId}/projects`, payload);
      return res.data.data.project;
    },
    onSuccess: (created) => {
      setCreateOpen(false);
      setCreateError('');
      setForm({ name: '', key: '', description: '', visibility: 'PUBLIC', priority: 'MEDIUM', deadline: '' });
      queryClient.invalidateQueries({ queryKey: ['projects', orgId] });
      queryClient.invalidateQueries({ queryKey: ['projects-overview', orgId] });
      pushToast({ type: 'success', message: `Project ${created.key} created` });
    },
    onError: (err) => {
      setCreateError(err.response?.data?.error?.message || 'Failed to create project');
    },
  });

  const updateProject = useMutation({
    mutationFn: async ({ projectId, payload }) => {
      const res = await apiClient.patch(`/orgs/${orgId}/projects/${projectId}`, payload);
      return res.data.data.project;
    },
    onSuccess: () => {
      setEditingProject(null);
      setEditError('');
      queryClient.invalidateQueries({ queryKey: ['projects', orgId] });
      pushToast({ type: 'success', message: 'Project updated' });
    },
    onError: (err) => {
      setEditError(err.response?.data?.error?.message || 'Failed to update project');
    },
  });

  const archiveProject = useMutation({
    mutationFn: async (projectId) => {
      await apiClient.post(`/orgs/${orgId}/projects/${projectId}/archive`);
    },
    onSuccess: () => {
      setArchiveTarget(null);
      setEditingProject(null);
      queryClient.invalidateQueries({ queryKey: ['projects', orgId] });
      pushToast({ type: 'info', message: 'Project archived' });
    },
    onError: (err) => {
      pushToast({ type: 'error', message: err.response?.data?.error?.message || 'Archive denied' });
      setArchiveTarget(null);
    },
  });

  const openEditDrawer = (project) => {
    setEditingProject(project);
    setEditError('');
    setEditForm({
      name: project.name,
      description: project.description || '',
      status: project.status,
      priority: project.priority,
      visibility: project.visibility,
      deadline: project.deadline ? project.deadline.slice(0, 10) : '',
      version: project.version,
    });
  };

  const columns = [
    {
      key: 'key',
      header: 'Key',
      render: (row) => (
        <span className="font-mono text-[12px] font-semibold text-[var(--primary-text)]">
          {row.key}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Project',
      render: (row) => (
        <div className="min-w-0 max-w-[300px]">
          <p className="font-medium text-[var(--text-primary)] truncate">{row.name}</p>
          {row.description && (
            <p className="text-[12px] text-[var(--text-muted)] truncate">{row.description}</p>
          )}
        </div>
      ),
    },
    {
      key: 'visibility',
      header: 'Visibility',
      render: (row) => (
        <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
          {row.visibility === 'PRIVATE' ? (
            <Lock className="h-3.5 w-3.5 text-[var(--warning)]" />
          ) : (
            <Globe className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          )}
          {row.visibility === 'PRIVATE' ? 'Private' : 'Public'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Badge tone={STATUS_TONE[row.status] || 'neutral'}>{row.status}</Badge>,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => <Badge tone={PRIORITY_TONE[row.priority] || 'neutral'}>{row.priority}</Badge>,
    },
    {
      key: 'manager',
      header: 'Lead / Manager',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {row.managerId?.name || 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) =>
        canUpdate ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              openEditDrawer(row);
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> Configure
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Projects"
        description="Workspaces initiatives, visibility controls, and task boards."
        actions={
          canCreate ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New project
            </Button>
          ) : null
        }
      />

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
              if (!e.target.value) setSearchParams({});
            }}
            placeholder="Filter by name or key..."
            className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="h-9 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--text-primary)]"
        >
          <option value="">All statuses</option>
          <option value="PLANNING">Planning</option>
          <option value="ACTIVE">Active</option>
          <option value="ON_HOLD">On Hold</option>
          <option value="COMPLETED">Completed</option>
          <option value="ARCHIVED">Archived</option>
        </select>

        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => {
            setPage(1);
            setPriorityFilter(e.target.value);
          }}
          className="h-9 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--text-primary)]"
        >
          <option value="">All priorities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>

        <select
          aria-label="Filter by visibility"
          value={visibilityFilter}
          onChange={(e) => {
            setPage(1);
            setVisibilityFilter(e.target.value);
          }}
          className="h-9 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--text-primary)]"
        >
          <option value="">All visibility</option>
          <option value="PUBLIC">Public</option>
          <option value="PRIVATE">Private</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        rows={projects}
        loading={isLoading}
        onRowClick={(row) => navigate(`/orgs/${orgId}/projects/${row._id}`)}
        pagination={{
          page: meta.page,
          limit: meta.limit,
          total: meta.total,
          onPageChange: setPage,
        }}
        emptyState={
          <EmptyState
            icon={FolderKanban}
            title="No projects match your filters"
            description="Create a new project to organize tasks on a Kanban board, or clear active filters."
            action={
              canCreate ? (
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" /> Create project
                </Button>
              ) : null
            }
          />
        }
      />

      {/* Create Project Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create project"
        description="Define a project key and access visibility for your team."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setCreateError('');
            createProject.mutate({
              name: form.name.trim(),
              key: form.key.trim().toUpperCase(),
              description: form.description.trim(),
              visibility: form.visibility,
              priority: form.priority,
              deadline: form.deadline || null,
            });
          }}
          className="space-y-4"
        >
          {createError && <AlertBanner tone="danger" message={createError} />}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                label="Project name"
                required
                minLength={2}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Core Platform"
              />
            </div>
            <Input
              label="Key"
              required
              pattern="[A-Za-z0-9]{2,10}"
              value={form.key}
              onChange={(e) => setForm((f) => ({ ...f, key: e.target.value.toUpperCase() }))}
              placeholder="ENG"
              className="uppercase font-mono"
            />
          </div>
          <Textarea
            label="Description"
            rows={3}
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            placeholder="Scope, goals, and key deliverables..."
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Visibility"
              value={form.visibility}
              onChange={(e) => setForm((f) => ({ ...f, visibility: e.target.value }))}
            >
              <option value="PUBLIC">Public</option>
              <option value="PRIVATE">Private</option>
            </Select>
            <Select
              label="Priority"
              value={form.priority}
              onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="CRITICAL">Critical</option>
            </Select>
            <Input
              label="Deadline"
              type="date"
              value={form.deadline}
              onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createProject.isPending}>
              Create project
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Project Drawer */}
      <Drawer
        open={Boolean(editingProject)}
        onClose={() => setEditingProject(null)}
        subtitle={editingProject ? `${editingProject.key} · v${editingProject.version}` : ''}
        title={editingProject?.name || 'Project settings'}
      >
        {editingProject && (
          <div className="space-y-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setEditError('');
                updateProject.mutate({
                  projectId: editingProject._id,
                  payload: {
                    name: editForm.name.trim(),
                    description: editForm.description.trim(),
                    status: editForm.status,
                    priority: editForm.priority,
                    visibility: editForm.visibility,
                    deadline: editForm.deadline || null,
                    version: editForm.version,
                  },
                });
              }}
              className="space-y-4"
            >
              {editError && <AlertBanner tone="danger" message={editError} />}
              <Input
                label="Project name"
                required
                minLength={2}
                value={editForm.name || ''}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
              />
              <Textarea
                label="Description"
                rows={3}
                value={editForm.description || ''}
                onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="Status"
                  value={editForm.status}
                  onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value }))}
                >
                  <option value="PLANNING">Planning</option>
                  <option value="ACTIVE">Active</option>
                  <option value="ON_HOLD">On Hold</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="ARCHIVED">Archived</option>
                </Select>
                <Select
                  label="Priority"
                  value={editForm.priority}
                  onChange={(e) => setEditForm((f) => ({ ...f, priority: e.target.value }))}
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="CRITICAL">Critical</option>
                </Select>
                <Select
                  label="Visibility"
                  value={editForm.visibility}
                  onChange={(e) => setEditForm((f) => ({ ...f, visibility: e.target.value }))}
                >
                  <option value="PUBLIC">Public</option>
                  <option value="PRIVATE">Private</option>
                </Select>
                <Input
                  label="Deadline"
                  type="date"
                  value={editForm.deadline || ''}
                  onChange={(e) => setEditForm((f) => ({ ...f, deadline: e.target.value }))}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setEditingProject(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={updateProject.isPending}>
                  Save changes
                </Button>
              </div>
            </form>

            {canArchive && editingProject.status !== 'ARCHIVED' && (
              <div className="border-t border-[var(--border)] pt-5">
                <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Archive project
                </h3>
                <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                  Marks the project as archived while preserving existing task history.
                </p>
                <Button
                  variant="dangerOutline"
                  size="sm"
                  className="mt-3"
                  onClick={() => setArchiveTarget(editingProject)}
                >
                  <Archive className="h-3.5 w-3.5" /> Archive project
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => archiveProject.mutate(archiveTarget._id)}
        loading={archiveProject.isPending}
        title="Archive project"
        message={`Archive "${archiveTarget?.name}"? Tasks remain readable but the project will be marked ARCHIVED.`}
        confirmLabel="Archive"
        variant="danger"
      />
    </div>
  );
}
