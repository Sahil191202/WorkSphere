import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Laptop, Shield } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { ThemeToggle } from '../../components/layout/ThemeToggle.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { DataTable } from '../../components/ui/DataTable.jsx';
import { AlertBanner, useToastStore } from '../../components/ui/Feedback.jsx';
import { Input } from '../../components/ui/FormControls.jsx';
import { ConfirmDialog } from '../../components/ui/Overlays.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { useAuthStore } from '../../stores/authStore.js';

export function AccountSettingsPage() {
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const storeUser = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);
  const accessToken = useAuthStore((s) => s.accessToken);

  const [name, setName] = useState(storeUser?.name || '');
  const [avatarUrl, setAvatarUrl] = useState(storeUser?.avatarUrl || '');
  const [profileError, setProfileError] = useState('');
  const [revokeTarget, setRevokeTarget] = useState(null);

  const { data: meData } = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const res = await apiClient.get('/users/me');
      return res.data.data.user;
    },
  });

  useEffect(() => {
    if (meData) {
      setName(meData.name || '');
      setAvatarUrl(meData.avatarUrl || '');
    }
  }, [meData]);

  const { data: sessions = [], isLoading: sessionsLoading } = useQuery({
    queryKey: ['auth-sessions'],
    queryFn: async () => {
      const res = await apiClient.get('/auth/sessions');
      return res.data.data.sessions;
    },
  });

  const updateProfile = useMutation({
    mutationFn: async (payload) => {
      const res = await apiClient.patch('/users/me', payload);
      return res.data.data.user;
    },
    onSuccess: (updatedUser) => {
      setProfileError('');
      setSession({ user: updatedUser, accessToken });
      queryClient.invalidateQueries({ queryKey: ['me'] });
      pushToast({ type: 'success', message: 'Profile updated' });
    },
    onError: (err) => {
      setProfileError(err.response?.data?.error?.message || 'Unable to update profile');
    },
  });

  const revokeSession = useMutation({
    mutationFn: async (sessionId) => {
      await apiClient.delete(`/auth/sessions/${sessionId}`);
    },
    onSuccess: () => {
      setRevokeTarget(null);
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
      pushToast({ type: 'success', message: 'Device session revoked' });
    },
  });

  const activeUser = meData || storeUser;

  const sessionColumns = [
    {
      key: 'userAgent',
      header: 'Device / Client',
      render: (row) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <Laptop className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate max-w-[260px] font-medium text-[var(--text-primary)]">
                {row.userAgent || 'Unknown device'}
              </span>
              {row.isCurrent && <Badge tone="primary">Current</Badge>}
            </div>
            <span className="text-[11px] text-[var(--text-muted)] font-mono">
              IP: {row.ipAddress || 'unknown'}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'lastUsedAt',
      header: 'Last Active',
      render: (row) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {new Date(row.lastUsedAt).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) =>
        row.isCurrent ? (
          <span className="text-[12px] text-[var(--text-muted)]">Active</span>
        ) : (
          <Button variant="dangerOutline" size="sm" onClick={() => setRevokeTarget(row)}>
            Revoke
          </Button>
        ),
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/workspaces"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" /> Back to workspaces
          </Link>
          <ThemeToggle showLabel />
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
        <PageHeader
          title="Account Settings"
          description="Manage your personal identity, verification status, and active device sessions."
          actions={
            activeUser?.isSuperAdmin ? (
              <Badge tone="info">
                <Shield className="h-3 w-3" /> Platform Super Admin
              </Badge>
            ) : null
          }
        />

        <section className="grid gap-6 md:grid-cols-3 border-b border-[var(--border)] pb-8">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">Profile</h2>
            <p className="mt-1 text-[12px] text-[var(--text-muted)]">
              Your name and avatar appear across workspaces, tasks, and comments.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateProfile.mutate({
                name: name.trim(),
                avatarUrl: avatarUrl.trim() ? avatarUrl.trim() : null,
              });
            }}
            className="md:col-span-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
          >
            {profileError && <AlertBanner tone="danger" message={profileError} />}
            <Input label="Email address" value={activeUser?.email || ''} disabled />
            <Input
              label="Full name"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              label="Avatar URL"
              type="url"
              placeholder="https://example.com/avatar.png"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
            />
            <div className="flex items-center justify-between pt-2">
              <div className="text-[12px] text-[var(--text-muted)]">
                Email verification:{' '}
                <Badge tone={activeUser?.isEmailVerified ? 'success' : 'warning'}>
                  {activeUser?.isEmailVerified ? 'Verified' : 'Unverified'}
                </Badge>
              </div>
              <Button type="submit" loading={updateProfile.isPending}>
                Save profile
              </Button>
            </div>
          </form>
        </section>

        <section className="space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Active Sessions
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Revoking a session immediately invalidates its refresh family and access token.
            </p>
          </div>

          <DataTable
            columns={sessionColumns}
            rows={sessions}
            loading={sessionsLoading}
          />
        </section>
      </main>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => revokeSession.mutate(revokeTarget._id)}
        loading={revokeSession.isPending}
        title="Revoke device session"
        message={`This will immediately sign out "${revokeTarget?.userAgent || 'this device'}" and require re-authentication.`}
        confirmLabel="Revoke session"
      />
    </div>
  );
}
