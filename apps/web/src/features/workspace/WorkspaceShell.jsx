import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  FolderKanban,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  User,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { ThemeToggle } from '../../components/layout/ThemeToggle.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { hasRolePermission, PERMISSIONS, ROLE_LABELS } from '../../lib/permissions.js';
import { useAuthStore } from '../../stores/authStore.js';

export function WorkspaceShell() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setActiveOrgId = useAuthStore((s) => s.setActiveOrgId);
  const clearSession = useAuthStore((s) => s.clearSession);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    if (orgId) setActiveOrgId(orgId);
  }, [orgId, setActiveOrgId]);

  const { data: orgInfo } = useQuery({
    queryKey: ['organization', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}`);
      return res.data.data;
    },
    enabled: Boolean(orgId),
  });

  const { data: myOrgs = [] } = useQuery({
    queryKey: ['my-organizations'],
    queryFn: async () => {
      const res = await apiClient.get('/users/me/organizations');
      return res.data.data.organizations;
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

  const myRole = orgInfo?.myRole;
  const canReadDirectory = hasRolePermission(myRole, PERMISSIONS.MEMBER_READ_DIRECTORY);
  const canUpdateSettings = hasRolePermission(myRole, PERMISSIONS.ORG_UPDATE_SETTINGS);

  const workspaceItems = [
    { to: `/orgs/${orgId}`, end: true, icon: LayoutDashboard, label: 'Overview', visible: true },
    { to: `/orgs/${orgId}/projects`, icon: FolderKanban, label: 'Projects', visible: true },
    { to: `/orgs/${orgId}/chat`, icon: MessageSquare, label: 'Chat', visible: true },
    { to: `/orgs/${orgId}/teams`, icon: UsersRound, label: 'Teams', visible: canReadDirectory },
    { to: `/orgs/${orgId}/members`, icon: Users, label: 'Members', visible: canReadDirectory },
  ].filter((i) => i.visible);

  const adminItems = [
    { to: `/orgs/${orgId}/settings`, icon: Settings, label: 'Settings', visible: canUpdateSettings },
  ].filter((i) => i.visible);

  const navLinkClass = ({ isActive }) =>
    `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors ${
      isActive
        ? 'bg-[var(--primary-subtle)] text-[var(--primary-text)]'
        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
    }`;

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col justify-between">
      <div className="space-y-5">
        <div className="flex h-14 items-center justify-between border-b border-[var(--border)] px-3">
          <Link
            to="/workspaces"
            className="flex items-center gap-2 min-w-0"
            onClick={() => isMobile && setMobileOpen(false)}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--primary)] text-white">
              <Layers className="h-4 w-4" />
            </div>
            {(!collapsed || isMobile) && (
              <span className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                WorkSphere
              </span>
            )}
          </Link>

          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        {(!collapsed || isMobile) && orgInfo?.organization && (
          <div className="px-3">
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2">
              <p className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                {orgInfo.organization.name}
              </p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                  /{orgInfo.organization.slug}
                </span>
                <Badge tone="neutral">{ROLE_LABELS[myRole] || myRole}</Badge>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-4 px-2">
          <div>
            {(!collapsed || isMobile) && (
              <p className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Workspace
              </p>
            )}
            <nav className="space-y-0.5">
              {workspaceItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={navLinkClass}
                    title={collapsed && !isMobile ? item.label : undefined}
                    onClick={() => isMobile && setMobileOpen(false)}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
              })}
            </nav>
          </div>

          {adminItems.length > 0 && (
            <div>
              {(!collapsed || isMobile) && (
                <p className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Administration
                </p>
              )}
              <nav className="space-y-0.5">
                {adminItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={navLinkClass}
                      title={collapsed && !isMobile ? item.label : undefined}
                      onClick={() => isMobile && setMobileOpen(false)}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </nav>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-[var(--border)] p-2 space-y-1">
        <Link
          to="/workspaces"
          className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          onClick={() => isMobile && setMobileOpen(false)}
        >
          <Layers className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>All workspaces</span>}
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--background)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-[var(--border)] bg-[var(--surface)] transition-[width] duration-150 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-[var(--backdrop)]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <aside className="w-64 h-full border-r border-[var(--border)] bg-[var(--surface)]">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            {myOrgs.length > 0 && (
              <select
                aria-label="Switch organization"
                value={orgId}
                onChange={(e) => navigate(`/orgs/${e.target.value}`)}
                className="h-8 max-w-[180px] sm:max-w-[220px] rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] focus:border-[var(--primary)] focus:outline-none cursor-pointer"
              >
                {myOrgs.map((m) => (
                  <option key={m.organization._id} value={m.organization._id}>
                    {m.organization.name} ({ROLE_LABELS[m.role] || m.role})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = searchTerm.trim();
                navigate(
                  q
                    ? `/orgs/${orgId}/projects?search=${encodeURIComponent(q)}`
                    : `/orgs/${orgId}/projects`
                );
              }}
              className="hidden sm:block relative"
            >
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search projects..."
                className="h-8 w-44 md:w-56 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--surface)] focus:border-[var(--primary)] focus:outline-none"
              />
            </form>

            <ThemeToggle />

            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((o) => !o)}
                className="inline-flex h-8 items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded bg-[var(--primary-subtle)] text-[11px] font-semibold text-[var(--primary-text)]">
                  {user?.name?.slice(0, 1).toUpperCase() || 'U'}
                </span>
                <span className="hidden md:inline max-w-[110px] truncate">{user?.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              </button>

              {userMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setUserMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-1.5 w-52 z-50 rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] shadow-[var(--shadow-md)] py-1">
                    <div className="border-b border-[var(--border)] px-3 py-2">
                      <p className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                        {user?.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {user?.email}
                      </p>
                    </div>
                    <Link
                      to="/account"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                    >
                      <User className="h-3.5 w-3.5" /> Account &amp; Sessions
                    </Link>
                    <Link
                      to="/workspaces"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Layers className="h-3.5 w-3.5" /> Switch Workspace
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 border-t border-[var(--border)] px-3 py-2 text-[12px] text-[var(--danger-text)] hover:bg-[var(--danger-subtle)] cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
          <Outlet context={{ orgInfo }} />
        </main>
      </div>
    </div>
  );
}
