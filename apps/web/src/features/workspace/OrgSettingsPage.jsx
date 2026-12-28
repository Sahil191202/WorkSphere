import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { AlertBanner, useToastStore } from '../../components/ui/Feedback.jsx';
import { Input } from '../../components/ui/FormControls.jsx';
import { ConfirmDialog } from '../../components/ui/Overlays.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { hasRolePermission, PERMISSIONS } from '../../lib/permissions.js';

export function OrgSettingsPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const { orgInfo } = useOutletContext() || {};
  const org = orgInfo?.organization;
  const myRole = orgInfo?.myRole;

  const canDelete = hasRolePermission(myRole, PERMISSIONS.ORG_DELETE);

  const [name, setName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [allowPublicProjects, setAllowPublicProjects] = useState(true);
  const [saveError, setSaveError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    if (org) {
      setName(org.name || '');
      setLogoUrl(org.logoUrl || '');
      setAllowPublicProjects(org.settings?.allowPublicProjects ?? true);
    }
  }, [org]);

  const updateOrg = useMutation({
    mutationFn: async (payload) => {
      const res = await apiClient.patch(`/orgs/${orgId}`, payload);
      return res.data.data.organization;
    },
    onSuccess: () => {
      setSaveError('');
      queryClient.invalidateQueries({ queryKey: ['organization', orgId] });
      queryClient.invalidateQueries({ queryKey: ['my-organizations'] });
      pushToast({ type: 'success', message: 'Organization settings saved' });
    },
    onError: (err) => {
      setSaveError(err.response?.data?.error?.message || 'Unable to save settings');
    },
  });

  const deleteOrg = useMutation({
    mutationFn: async () => {
      await apiClient.delete(`/orgs/${orgId}`);
    },
    onSuccess: () => {
      setDeleteOpen(false);
      queryClient.invalidateQueries({ queryKey: ['my-organizations'] });
      pushToast({ type: 'info', message: 'Organization deleted' });
      navigate('/workspaces', { replace: true });
    },
  });

  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader
        title="Organization Settings"
        description="Configure workspace identity, project visibility defaults, and lifecycle."
      />

      <section className="grid gap-6 md:grid-cols-3 border-b border-[var(--border)] pb-8">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">General</h2>
          <p className="mt-1 text-[12px] text-[var(--text-muted)]">
            Organization display name and workspace identifier.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateOrg.mutate({
              name: name.trim(),
              logoUrl: logoUrl.trim() ? logoUrl.trim() : null,
              settings: { allowPublicProjects },
            });
          }}
          className="md:col-span-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
        >
          {saveError && <AlertBanner tone="danger" message={saveError} />}
          <Input
            label="Organization name"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input label="Workspace slug" value={org?.slug || ''} disabled />
          <Input
            label="Logo URL"
            type="url"
            placeholder="https://example.com/logo.png"
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
          />

          <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={allowPublicProjects}
              onChange={(e) => setAllowPublicProjects(e.target.checked)}
              className="mt-0.5"
            />
            <div>
              <span className="block text-[13px] font-medium text-[var(--text-primary)]">
                Allow public organization projects
              </span>
              <span className="block text-[12px] text-[var(--text-muted)]">
                When enabled, projects marked Public are visible to all internal employees.
              </span>
            </div>
          </label>

          <div className="flex justify-end pt-2">
            <Button type="submit" loading={updateOrg.isPending}>
              Save settings
            </Button>
          </div>
        </form>
      </section>

      {canDelete && (
        <section className="grid gap-6 md:grid-cols-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--danger-text)]">Danger Zone</h2>
            <p className="mt-1 text-[12px] text-[var(--text-muted)]">
              Permanently deletes this organization, memberships, and invitations.
            </p>
          </div>
          <div className="md:col-span-2 rounded-lg border border-[var(--danger)]/30 bg-[var(--surface)] p-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-[13px] font-medium text-[var(--text-primary)]">
                Delete {org?.name}
              </p>
              <p className="text-[12px] text-[var(--text-muted)]">
                This action is irreversible and removes all workspace access.
              </p>
            </div>
            <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => deleteOrg.mutate()}
        loading={deleteOrg.isPending}
        title="Delete organization"
        message={`Permanently delete "${org?.name}" and revoke all member access?`}
        confirmLabel="Delete permanently"
      />
    </div>
  );
}
