import axios from 'axios';

/**
 * Shared Axios instance for WorkSphere API calls.
 * withCredentials ensures HttpOnly refresh cookies are sent on /auth/refresh.
 */
export const apiClient = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  timeout: 10_000,
  headers: {
    'Content-Type': 'application/json',
  },
});
