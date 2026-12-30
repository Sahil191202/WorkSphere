import { io } from 'socket.io-client';
import { useAuthStore } from '../stores/authStore.js';
import { refreshAccessToken } from './apiClient.js';

let socketInstance = null;

/**
 * Returns a shared Socket.IO client authenticated with the active in-memory Access JWT.
 */
export function getSocket() {
  const token = useAuthStore.getState().accessToken;
  if (!token) return null;

  if (!socketInstance) {
    socketInstance = io('/', {
      auth: { token },
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });

    socketInstance.on('connect_error', async (err) => {
      if (err?.message === 'UNAUTHORIZED' || err?.message === 'SESSION_REVOKED') {
        try {
          const freshToken = await refreshAccessToken();
          socketInstance.auth = { token: freshToken };
          socketInstance.connect();
        } catch {
          // Session truly expired; authStore handles redirect
        }
      }
    });
  } else {
    socketInstance.auth = { token };
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
  }

  return socketInstance;
}

export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
