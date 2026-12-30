import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ToastViewport } from '../components/ui/Feedback.jsx';
import { AccountSettingsPage } from '../features/account/AccountSettingsPage.jsx';
import { ForgotPasswordPage, LoginPage, RegisterPage } from '../features/auth/AuthPages.jsx';
import { ChatPage } from '../features/chat/ChatPage.jsx';
import { ProjectsPage } from '../features/projects/ProjectsPage.jsx';
import { KanbanBoardPage } from '../features/tasks/KanbanBoardPage.jsx';
import { OrgSettingsPage } from '../features/workspace/OrgSettingsPage.jsx';
import { MembersPage, TeamsPage } from '../features/workspace/TeamsAndMembersPages.jsx';
import { WorkspaceOverviewPage } from '../features/workspace/WorkspaceOverviewPage.jsx';
import { WorkspaceShell } from '../features/workspace/WorkspaceShell.jsx';
import { WorkspacesPage } from '../features/workspace/WorkspacesPage.jsx';
import { apiClient, refreshAccessToken } from '../lib/apiClient.js';
import { useAuthStore } from '../stores/authStore.js';
import { ThemeProvider } from './ThemeProvider.jsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 20_000,
    },
  },
});

function AuthBootstrap({ children }) {
  const setSession = useAuthStore((s) => s.setSession);
  const setBootstrapped = useAuthStore((s) => s.setBootstrapped);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const token = await refreshAccessToken();
        const meRes = await apiClient.get('/users/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (active) {
          setSession({ user: meRes.data.data.user, accessToken: token });
        }
      } catch (_err) {
        if (active) setBootstrapped();
      }
    }
    restoreSession();
    return () => {
      active = false;
    };
  }, [setSession, setBootstrapped]);

  return children;
}

function ProtectedRoute({ children }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const isBootstrapping = useAuthStore((s) => s.isBootstrapping);
  const location = useLocation();

  if (isBootstrapping) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[13px] text-[var(--text-muted)]">
        Restoring session...
      </div>
    );
  }

  if (!accessToken) {
    const target = `${location.pathname}${location.search}`;
    const loginPath =
      target && target !== '/workspaces'
        ? `/login?redirect=${encodeURIComponent(target)}`
        : '/login';
    return <Navigate to={loginPath} replace />;
  }

  return children;
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthBootstrap>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route
                path="/workspaces"
                element={
                  <ProtectedRoute>
                    <WorkspacesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/account"
                element={
                  <ProtectedRoute>
                    <AccountSettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/orgs/:orgId"
                element={
                  <ProtectedRoute>
                    <WorkspaceShell />
                  </ProtectedRoute>
                }
              >
                <Route index element={<WorkspaceOverviewPage />} />
                <Route path="projects" element={<ProjectsPage />} />
                <Route path="projects/:projectId" element={<KanbanBoardPage />} />
                <Route path="chat" element={<ChatPage />} />
                <Route path="teams" element={<TeamsPage />} />
                <Route path="members" element={<MembersPage />} />
                <Route path="settings" element={<OrgSettingsPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/workspaces" replace />} />
            </Routes>
          </BrowserRouter>
          <ToastViewport />
        </AuthBootstrap>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
