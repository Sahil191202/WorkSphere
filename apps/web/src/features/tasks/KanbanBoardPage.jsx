import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckSquare,
  Columns3,
  List,
  MessageSquare,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { AlertBanner, EmptyState, Skeleton, useToastStore } from '../../components/ui/Feedback.jsx';
import { Input, Select, Textarea } from '../../components/ui/FormControls.jsx';
import { ConfirmDialog, Drawer, Modal } from '../../components/ui/Overlays.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { hasRolePermission, PERMISSIONS } from '../../lib/permissions.js';

const COLUMNS = [
  { id: 'TODO', label: 'To Do', tone: 'neutral' },
  { id: 'IN_PROGRESS', label: 'In Progress', tone: 'info' },
  { id: 'IN_REVIEW', label: 'In Review', tone: 'warning' },
  { id: 'DONE', label: 'Done', tone: 'success' },
];

const PRIORITY_TONE = {
  URGENT: 'danger',
  HIGH: 'warning',
  MEDIUM: 'info',
  LOW: 'neutral',
};

export function KanbanBoardPage() {
  const { orgId, projectId } = useParams();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const { orgInfo } = useOutletContext() || {};
  const myRole = orgInfo?.myRole;

  const canCreate = hasRolePermission(myRole, PERMISSIONS.TASK_CREATE);
  const canUpdate = hasRolePermission(myRole, PERMISSIONS.TASK_UPDATE);
  const canDelete = hasRolePermission(myRole, PERMISSIONS.TASK_DELETE);
  const canBulk = hasRolePermission(myRole, PERMISSIONS.TASK_BULK_UPDATE);
  const canReadDirectory = hasRolePermission(myRole, PERMISSIONS.MEMBER_READ_DIRECTORY);

  const [viewMode, setViewMode] = useState('board');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState('DONE');

  // Create Task Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    priority: 'MEDIUM',
    status: 'TODO',
    dueDate: '',
  });
  const [createError, setCreateError] = useState('');

  // Task Detail Drawer
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [drawerForm, setDrawerForm] = useState(null);
  const [conflictBanner, setConflictBanner] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { data: project } = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/projects/${projectId}`);
      return res.data.data.project;
    },
  });

  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ['tasks', orgId, projectId, search, priorityFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '100' });
      if (search.trim()) params.set('search', search.trim());
      if (priorityFilter) params.set('priority', priorityFilter);
      const res = await apiClient.get(`/orgs/${orgId}/projects/${projectId}/tasks?${params.toString()}`);
      return res.data.data.tasks;
    },
  });

  const { data: orgMembers = [] } = useQuery({
    queryKey: ['members-picker', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/members?limit=100`);
      return res.data.data.members;
    },
    enabled: canReadDirectory,
  });

  const { data: taskDetail, refetch: refetchDetail } = useQuery({
    queryKey: ['task-detail', orgId, selectedTaskId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/tasks/${selectedTaskId}`);
      return res.data.data;
    },
    enabled: Boolean(selectedTaskId),
  });

  useEffect(() => {
    if (taskDetail?.task) {
      setDrawerForm({
        title: taskDetail.task.title,
        description: taskDetail.task.description || '',
        status: taskDetail.task.status,
        priority: taskDetail.task.priority,
        dueDate: taskDetail.task.dueDate ? taskDetail.task.dueDate.slice(0, 10) : '',
        assigneeIds: (taskDetail.task.assigneeIds || []).map((u) => u._id || u),
        version: taskDetail.task.version,
      });
    }
  }, [taskDetail]);

  const { data: comments = [] } = useQuery({
    queryKey: ['task-comments', orgId, selectedTaskId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/tasks/${selectedTaskId}/comments`);
      return res.data.data.comments;
    },
    enabled: Boolean(selectedTaskId),
  });

  const createTask = useMutation({
    mutationFn: async (payload) => {
      const res = await apiClient.post(`/orgs/${orgId}/projects/${projectId}/tasks`, payload, {
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });
      return res.data.data.task;
    },
    onSuccess: (created) => {
      setCreateOpen(false);
      setCreateError('');
      setNewTask({ title: '', description: '', priority: 'MEDIUM', status: 'TODO', dueDate: '' });
      setSubtaskTitle('');
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
      if (selectedTaskId) {
        queryClient.invalidateQueries({ queryKey: ['task-detail', orgId, selectedTaskId] });
      }
      pushToast({ type: 'success', message: `Task ${created.taskKey} created` });
    },
    onError: (err) => {
      setCreateError(err.response?.data?.error?.message || 'Unable to create task');
    },
  });

  const updateTask = useMutation({
    mutationFn: async ({ taskId, payload }) => {
      const res = await apiClient.patch(`/orgs/${orgId}/tasks/${taskId}`, payload);
      return res.data.data.task;
    },
    onSuccess: () => {
      setConflictBanner('');
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
      if (selectedTaskId) {
        queryClient.invalidateQueries({ queryKey: ['task-detail', orgId, selectedTaskId] });
      }
      pushToast({ type: 'success', message: 'Task updated' });
    },
    onError: (err) => {
      if (err.response?.status === 409) {
        setConflictBanner(
          'This task was modified by another teammate. Reloaded latest server state.'
        );
        queryClient.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
        if (selectedTaskId) refetchDetail();
      } else {
        pushToast({ type: 'error', message: err.response?.data?.error?.message || 'Update failed' });
      }
    },
  });

  const bulkUpdate = useMutation({
    mutationFn: async () => {
      const res = await apiClient.patch(`/orgs/${orgId}/tasks/bulk`, {
        taskIds: selectedIds,
        status: bulkStatus,
      });
      return res.data.data;
    },
    onSuccess: (data) => {
      setSelectedIds([]);
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
      pushToast({ type: 'success', message: `Updated ${data.updatedCount} tasks` });
    },
  });

  const deleteTask = useMutation({
    mutationFn: async (taskId) => {
      await apiClient.delete(`/orgs/${orgId}/tasks/${taskId}`);
    },
    onSuccess: () => {
      setDeleteTarget(null);
      setSelectedTaskId(null);
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
      pushToast({ type: 'info', message: 'Task deleted' });
    },
    onError: (err) => {
      pushToast({ type: 'error', message: err.response?.data?.error?.message || 'Delete denied' });
      setDeleteTarget(null);
    },
  });

  const addComment = useMutation({
    mutationFn: async ({ taskId, body }) => {
      const res = await apiClient.post(`/orgs/${orgId}/tasks/${taskId}/comments`, { body });
      return res.data.data.comment;
    },
    onSuccess: () => {
      setCommentBody('');
      queryClient.invalidateQueries({ queryKey: ['task-comments', orgId, selectedTaskId] });
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
    },
  });

  const toggleSelect = (taskId) => {
    setSelectedIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId]
    );
  };

  const listColumns = [
    ...(canBulk
      ? [
          {
            key: 'select',
            header: '',
            render: (row) => (
              <input
                type="checkbox"
                checked={selectedIds.includes(row._id)}
                onClick={(e) => e.stopPropagation()}
                onChange={() => toggleSelect(row._id)}
                aria-label={`Select ${row.taskKey}`}
              />
            ),
          },
        ]
      : []),
    {
      key: 'taskKey',
      header: 'Key',
      render: (row) => (
        <span className="font-mono text-[12px] font-medium text-[var(--primary-text)]">
          {row.taskKey}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'Title',
      render: (row) => <span className="font-medium text-[var(--text-primary)]">{row.title}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const col = COLUMNS.find((c) => c.id === row.status);
        return <Badge tone={col?.tone || 'neutral'}>{col?.label || row.status}</Badge>;
      },
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => (
        <Badge tone={PRIORITY_TONE[row.priority] || 'neutral'}>{row.priority}</Badge>
      ),
    },
    {
      key: 'comments',
      header: 'Comments',
      align: 'right',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-muted)]">{row.commentCount}</span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[
          { label: 'Projects', to: `/orgs/${orgId}/projects` },
          { label: project ? `${project.key} — ${project.name}` : 'Board' },
        ]}
        title={project ? project.name : 'Project Tasks'}
        description={project?.description || 'Track task execution across workflow states.'}
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
                  viewMode === 'board'
                    ? 'bg-[var(--primary-subtle)] text-[var(--primary-text)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" /> Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[12px] font-medium cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-[var(--primary-subtle)] text-[var(--primary-text)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <List className="h-3.5 w-3.5" /> List
              </button>
            </div>

            {canCreate && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> New task
              </Button>
            )}
          </div>
        }
      />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-60">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks or keys..."
              className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="h-9 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--text-primary)]"
          >
            <option value="">All priorities</option>
            <option value="URGENT">Urgent</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </div>

        {canBulk && selectedIds.length > 0 && (
          <div className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5">
            <CheckSquare className="h-3.5 w-3.5 text-[var(--primary)]" />
            <span className="text-[12px] font-medium">{selectedIds.length} selected</span>
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value)}
              className="h-7 rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px]"
            >
              {COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <Button size="sm" loading={bulkUpdate.isPending} onClick={() => bulkUpdate.mutate()}>
              Apply
            </Button>
          </div>
        )}
      </div>

      {conflictBanner && (
        <AlertBanner
          tone="warning"
          title="Concurrent edit conflict (409)"
          message={conflictBanner}
        />
      )}

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((col) => (
            <div
              key={col}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 space-y-3"
            >
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ))}
        </div>
      ) : viewMode === 'list' ? (
        <DataTable
          columns={listColumns}
          rows={tasks}
          onRowClick={(row) => setSelectedTaskId(row._id)}
          emptyState={
            <EmptyState
              title="No tasks found"
              description="Create a task to start tracking work in this project."
            />
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 items-start">
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.id);
            return (
              <section
                key={col.id}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/70 p-2.5 space-y-2.5 min-h-[420px]"
              >
                <div className="flex items-center justify-between px-1.5 py-1">
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                    {col.label}
                  </span>
                  <span className="rounded bg-[var(--surface)] border border-[var(--border)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                    {colTasks.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {colTasks.map((task) => (
                    <article
                      key={task._id}
                      onClick={() => setSelectedTaskId(task._id)}
                      className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2.5 hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span className="font-mono font-medium text-[var(--primary-text)]">
                          {task.taskKey}
                        </span>
                        <span className="font-mono">v{task.version}</span>
                      </div>

                      <h3 className="text-[13px] font-medium text-[var(--text-primary)] leading-snug">
                        {task.title}
                      </h3>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <Badge tone={PRIORITY_TONE[task.priority] || 'neutral'}>
                          {task.priority}
                        </Badge>

                        <div
                          className="flex items-center gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {task.commentCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                              <MessageSquare className="h-3 w-3" /> {task.commentCount}
                            </span>
                          )}
                          {canUpdate && (
                            <select
                              aria-label={`Status for ${task.taskKey}`}
                              value={task.status}
                              onChange={(e) =>
                                updateTask.mutate({
                                  taskId: task._id,
                                  payload: { status: e.target.value, version: task.version },
                                })
                              }
                              className="h-6 rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer"
                            >
                              {COLUMNS.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Create Task Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New task"
        description={project ? `Create an issue under ${project.key}` : undefined}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setCreateError('');
            createTask.mutate({
              title: newTask.title.trim(),
              description: newTask.description.trim(),
              priority: newTask.priority,
              status: newTask.status,
              dueDate: newTask.dueDate || null,
            });
          }}
          className="space-y-4"
        >
          {createError && <AlertBanner tone="danger" message={createError} />}
          <Input
            label="Title"
            required
            minLength={2}
            value={newTask.title}
            onChange={(e) => setNewTask((t) => ({ ...t, title: e.target.value }))}
            placeholder="Implement Redis rate limiter"
          />
          <Textarea
            label="Description"
            rows={3}
            value={newTask.description}
            onChange={(e) => setNewTask((t) => ({ ...t, description: e.target.value }))}
            placeholder="Acceptance criteria and implementation notes..."
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Status"
              value={newTask.status}
              onChange={(e) => setNewTask((t) => ({ ...t, status: e.target.value }))}
            >
              {COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
            <Select
              label="Priority"
              value={newTask.priority}
              onChange={(e) => setNewTask((t) => ({ ...t, priority: e.target.value }))}
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="URGENT">Urgent</option>
            </Select>
            <Input
              label="Due date"
              type="date"
              value={newTask.dueDate}
              onChange={(e) => setNewTask((t) => ({ ...t, dueDate: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createTask.isPending}>
              Create task
            </Button>
          </div>
        </form>
      </Modal>

      {/* Task Detail Drawer */}
      <Drawer
        open={Boolean(selectedTaskId)}
        onClose={() => {
          setSelectedTaskId(null);
          setConflictBanner('');
        }}
        subtitle={
          taskDetail?.task ? `${taskDetail.task.taskKey} · Version ${taskDetail.task.version}` : ''
        }
        title={taskDetail?.task?.title || 'Loading task...'}
      >
        {taskDetail?.task && drawerForm && (
          <div className="space-y-6">
            {conflictBanner && <AlertBanner tone="warning" message={conflictBanner} />}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateTask.mutate({
                  taskId: taskDetail.task._id,
                  payload: {
                    title: drawerForm.title.trim(),
                    description: drawerForm.description.trim(),
                    status: drawerForm.status,
                    priority: drawerForm.priority,
                    dueDate: drawerForm.dueDate || null,
                    assigneeIds: drawerForm.assigneeIds,
                    version: drawerForm.version,
                  },
                });
              }}
              className="space-y-4"
            >
              <Input
                label="Title"
                required
                disabled={!canUpdate}
                value={drawerForm.title}
                onChange={(e) => setDrawerForm((f) => ({ ...f, title: e.target.value }))}
              />
              <Textarea
                label="Description"
                rows={4}
                disabled={!canUpdate}
                value={drawerForm.description}
                onChange={(e) => setDrawerForm((f) => ({ ...f, description: e.target.value }))}
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <Select
                  label="Status"
                  disabled={!canUpdate}
                  value={drawerForm.status}
                  onChange={(e) => setDrawerForm((f) => ({ ...f, status: e.target.value }))}
                >
                  {COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Priority"
                  disabled={!canUpdate}
                  value={drawerForm.priority}
                  onChange={(e) => setDrawerForm((f) => ({ ...f, priority: e.target.value }))}
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </Select>
                <Input
                  label="Due date"
                  type="date"
                  disabled={!canUpdate}
                  value={drawerForm.dueDate}
                  onChange={(e) => setDrawerForm((f) => ({ ...f, dueDate: e.target.value }))}
                />
              </div>

              {canReadDirectory && orgMembers.length > 0 && (
                <div className="space-y-1.5">
                  <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
                    Assignees
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {orgMembers.map((m) => {
                      const uid = m.userId?._id;
                      const active = drawerForm.assigneeIds.includes(uid);
                      return (
                        <button
                          key={uid}
                          type="button"
                          disabled={!canUpdate}
                          onClick={() =>
                            setDrawerForm((f) => ({
                              ...f,
                              assigneeIds: active
                                ? f.assigneeIds.filter((id) => id !== uid)
                                : [...f.assigneeIds, uid],
                            }))
                          }
                          className={`rounded-md border px-2 py-1 text-[12px] cursor-pointer transition-colors ${
                            active
                              ? 'border-[var(--primary)] bg-[var(--primary-subtle)] text-[var(--primary-text)] font-medium'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {m.userId?.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                {canDelete ? (
                  <Button
                    variant="dangerOutline"
                    size="sm"
                    onClick={() => setDeleteTarget(taskDetail.task)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                ) : (
                  <div />
                )}
                {canUpdate && (
                  <Button type="submit" size="sm" loading={updateTask.isPending}>
                    Save task
                  </Button>
                )}
              </div>
            </form>

            {/* Subtasks */}
            <div className="border-t border-[var(--border)] pt-5 space-y-3">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                Subtasks ({taskDetail.subtasks?.length || 0})
              </h3>
              {taskDetail.subtasks?.length > 0 && (
                <div className="rounded-md border border-[var(--border)] divide-y divide-[var(--border)]">
                  {taskDetail.subtasks.map((st) => (
                    <div
                      key={st._id}
                      className="flex items-center justify-between px-3 py-2 text-[12px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[var(--text-muted)]">{st.taskKey}</span>
                        <span className="truncate text-[var(--text-primary)]">{st.title}</span>
                      </div>
                      <Badge tone={st.status === 'DONE' ? 'success' : 'neutral'}>{st.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
              {canCreate && !taskDetail.task.parentTaskId && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (subtaskTitle.trim().length >= 2) {
                      createTask.mutate({
                        title: subtaskTitle.trim(),
                        parentTaskId: taskDetail.task._id,
                      });
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    minLength={2}
                    value={subtaskTitle}
                    onChange={(e) => setSubtaskTitle(e.target.value)}
                    placeholder="Add subtask..."
                    className="h-8 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px]"
                  />
                  <Button type="submit" variant="secondary" size="sm" loading={createTask.isPending}>
                    Add
                  </Button>
                </form>
              )}
            </div>

            {/* Comments */}
            <div className="border-t border-[var(--border)] pt-5 space-y-3">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                Activity &amp; Comments ({comments.length})
              </h3>
              <div className="space-y-2.5">
                {comments.map((c) => (
                  <div
                    key={c._id}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-[13px]"
                  >
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span className="font-medium text-[var(--text-primary)]">
                        {c.authorId?.name || 'Member'}
                      </span>
                      <span>{new Date(c.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 text-[var(--text-secondary)] whitespace-pre-wrap">{c.body}</p>
                  </div>
                ))}
              </div>
              {canUpdate && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (commentBody.trim()) {
                      addComment.mutate({ taskId: selectedTaskId, body: commentBody.trim() });
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Add a comment..."
                    className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px]"
                  />
                  <Button type="submit" size="md" loading={addComment.isPending}>
                    Comment
                  </Button>
                </form>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTask.mutate(deleteTarget._id)}
        loading={deleteTask.isPending}
        title="Delete task"
        message={`Permanently delete ${deleteTarget?.taskKey} ("${deleteTarget?.title}"), its subtasks, and comments?`}
        confirmLabel="Delete task"
      />
    </div>
  );
}
