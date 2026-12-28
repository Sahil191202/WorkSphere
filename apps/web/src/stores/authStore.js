import { create } from 'zustand';

/**
 * Keeps the short-lived accessToken strictly in memory (never localStorage) to mitigate XSS.
 * The HttpOnly ws_refresh_token cookie restores the session on page reload.
 */
export const useAuthStore = create((set) => ({
  user: null,
  accessToken: null,
  activeOrgId: null,
  isBootstrapping: true,

  setSession: ({ user, accessToken }) =>
    set((state) => ({
      user: user ?? state.user,
      accessToken,
      isBootstrapping: false,
    })),

  setAccessToken: (accessToken) => set({ accessToken }),

  setActiveOrgId: (activeOrgId) => set({ activeOrgId }),

  setBootstrapped: () => set({ isBootstrapping: false }),

  clearSession: () =>
    set({
      user: null,
      accessToken: null,
      activeOrgId: null,
      isBootstrapping: false,
    }),
}));
