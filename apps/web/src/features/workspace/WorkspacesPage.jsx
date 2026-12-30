import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Building2, Layers, LogOut, MailCheck, Plus, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ThemeToggle } from '../../components/layout/ThemeToggle.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { AlertBanner, EmptyState, Skeleton, useToastStore } from '../../components/ui/Feedback.jsx';
import { Input } from '../../components/ui/FormControls.jsx';
import { Modal } from '../../components/ui/Overlays.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { ROLE_LABELS } from '../../lib/permissions.js';
import { useAuthStore } from '../../stores/authStore.js';

export function WorkspacesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);

  const [createOpen, setCreateOpen] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [createError, setCreateError] = useState('');

  const [searchParams, setSearchParams] = useSearchParams();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteToken, setInviteToken] = useState('');
  const [inviteError, setInviteError] = useState('');

  useEffect(() => {
    const tokenFromUrl = searchParams.get('inviteToken');
    if (tokenFromUrl) {
      setInviteToken(tokenFromUrl);
      setInviteOpen(true);
      searchParams.delete('inviteToken');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: memberships = [], isLoading } = useQuery({
    queryKey: ['my-organizations'],
    queryFn: async () => {
      const res = await apiClient.get('/users/me/organizations');
      return res.data.data.organizations;
    },
  });

  const createOrg = useMutation({
    mutationFn: async ({ name, slug }) => {
      const payload = slug ? { name, slug } : { name };
      const res = await apiClient.post('/orgs', payload);
      return res.data.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['my-organizations'] });
      setCreateOpen(false);
      setOrgName('');
      setOrgSlug('');
      pushToast({ type: 'success', message: `Workspace "${data.organization.name}" created` });
      navigate(`/orgs/${data.organization._id}`);
    },
    onError: (err) => {
      setCreateError(err.response?.data?.error?.message || 'Could not create organization');
    },
  });

  const acceptInvite = useMutation({
    mutationFn: async (token) => {
      const res = await apiClient.post('/orgs/invitations/accept', { token });
      return res.data.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['my-organizations'] });
      setInviteOpen(false);
      setInviteToken('');
      pushToast({ type: 'success', message: 'Invitation accepted' });
      navigate(`/orgs/${data.organizationId}`);
    },
    onError: (err) => {
      setInviteError(err.response?.data?.error?.message || 'Invalid or expired invitation token');
    },
  });

  const rejectInvite = useMutation({
    mutationFn: async (token) => {
      await apiClient.post('/orgs/invitations/reject', { token });
    },
    onSuccess: () => {
      setInviteOpen(false);
      setInviteToken('');
      pushToast({ type: 'info', message: 'Invitation declined' });
    },
    onError: (err) => {
      setInviteError(err.response?.data?.error?.message || 'Unable to decline invitation');
    },
  });

  const handleLogout = async () => {
    try {
      await apiClient.post('/auth/logout');
    } finally {
      clearSession();
      navigate('/login');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--primary)] text-white">
              <Layers className="h-4 w-4" />
            </div>
            <span className="text-[14px] font-semibold text-[var(--text-primary)]">WorkSphere</span>
          </div>

          <div className="flex items-center gap-2">
            <Link to="/account">
              <Button variant="ghost" size="sm">
                <User className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{user?.name}</span>
              </Button>
            </Link>
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={handleLogout}>
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Workspaces
            </h1>
            <p className="text-[13px] text-[var(--text-secondary)]">
              Select an organization to enter its isolated workspace ({user?.email})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="md" onClick={() => setInviteOpen(true)}>
              <MailCheck className="h-4 w-4" /> Join via invite
            </Button>
            <Button variant="primary" size="md" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New organization
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
              >
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        ) : memberships.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No workspaces yet"
            description="Create an organization to start managing projects, teams, and tasks, or accept an invitation token from a colleague."
            action={
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> Create first organization
              </Button>
            }
          />
        ) : (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {memberships.map((m) => (
              <Link
                key={m.organization._id}
                to={`/orgs/${m.organization._id}`}
                className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-[var(--surface-hover)] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] text-[13px] font-semibold text-[var(--text-primary)]">
                    {m.organization.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                        {m.organization.name}
                      </span>
                      <Badge tone={m.role === 'OWNER' ? 'primary' : 'neutral'}>
                        {ROLE_LABELS[m.role] || m.role}
                      </Badge>
                    </div>
                    <p className="text-[12px] text-[var(--text-muted)] font-mono truncate">
                      /{m.organization.slug}
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
              </Link>
            ))}
          </div>
        )}
      </main>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create organization"
        description="Creates an isolated multi-tenant workspace with you as Owner."
      >
        <form
          id="create-org-form"
          onSubmit={(e) => {
            e.preventDefault();
            setCreateError('');
            createOrg.mutate({ name: orgName.trim(), slug: orgSlug.trim() || undefined });
          }}
          className="space-y-4"
        >
          {createError && <AlertBanner tone="danger" message={createError} />}
          <Input
            label="Organization name"
            required
            minLength={2}
            maxLength={100}
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="Acme Engineering"
          />
          <Input
            label="Workspace slug"
            hint="Optional. Lowercase letters, numbers, and hyphens only."
            pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
            value={orgSlug}
            onChange={(e) => setOrgSlug(e.target.value.toLowerCase())}
            placeholder="acme-engineering"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createOrg.isPending}>
              Create organization
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Respond to workspace invitation"
        description="Paste the invitation token issued to your registered email address."
      >
        <div className="space-y-4">
          {inviteError && <AlertBanner tone="danger" message={inviteError} />}
          <Input
            label="Invitation token"
            required
            value={inviteToken}
            onChange={(e) => setInviteToken(e.target.value)}
            placeholder="Paste invitation token"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="dangerOutline"
              disabled={!inviteToken.trim()}
              loading={rejectInvite.isPending}
              onClick={() => {
                setInviteError('');
                rejectInvite.mutate(inviteToken.trim());
              }}
            >
              Decline
            </Button>
            <Button
              variant="primary"
              disabled={!inviteToken.trim()}
              loading={acceptInvite.isPending}
              onClick={() => {
                setInviteError('');
                acceptInvite.mutate(inviteToken.trim());
              }}
            >
              Accept invitation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
