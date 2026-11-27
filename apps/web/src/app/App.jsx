import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Activity, Layers, ShieldCheck } from 'lucide-react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { apiClient } from '../lib/apiClient.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});

function FoundationStatusPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['api-status'],
    queryFn: async () => {
      const res = await apiClient.get('/');
      return res.data;
    },
  });

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-xl w-full rounded-2xl border border-slate-800 bg-slate-900/70 p-8 shadow-xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">WorkSphere</h1>
            <p className="text-sm text-slate-400">Multi-Tenant SaaS Workspace Platform</p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-slate-300">
              <Activity className="h-4 w-4 text-emerald-400" />
              API v1 Connection
            </span>
            {isLoading && <span className="text-amber-400">Checking...</span>}
            {isError && <span className="text-rose-400">Offline (start API on :4000)</span>}
            {data?.success && <span className="text-emerald-400">Operational</span>}
          </div>
          {data?.requestId && (
            <p className="text-xs text-slate-500 font-mono">
              requestId: {data.requestId}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-indigo-400" />
          <span>Phase 2 Foundation active — ready for Phase 3 Auth &amp; Multi-Tenancy</span>
        </div>
      </div>
    </main>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="*" element={<FoundationStatusPage />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
