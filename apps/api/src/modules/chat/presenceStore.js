/**
 * Tracks multi-tab online presence per (organizationId, userId) using socketId sets.
 * Uses Redis Sets when available (survives multi-instance API scaling) and falls
 * back seamlessly to an in-memory Map when Redis is unavailable.
 */
export function createPresenceStore({ redisClient = null } = {}) {
  // In-memory fallback: Map<orgId, Map<userId, Set<socketId>>>
  const memoryOrgMap = new Map();
  const PRESENCE_TTL_SECONDS = 60 * 60; // 1 hour safety TTL on Redis keys

  function redisUserKey(orgId, userId) {
    return `ws:${orgId}:presence:user:${userId}`;
  }

  function redisOrgOnlineKey(orgId) {
    return `ws:${orgId}:presence:online_users`;
  }

  return {
    async addSocket({ organizationId, userId, socketId }) {
      const orgId = String(organizationId);
      const uid = String(userId);

      if (redisClient) {
        const uKey = redisUserKey(orgId, uid);
        const oKey = redisOrgOnlineKey(orgId);
        const countBefore = await redisClient.scard(uKey);
        await redisClient
          .multi()
          .sadd(uKey, socketId)
          .expire(uKey, PRESENCE_TTL_SECONDS)
          .sadd(oKey, uid)
          .expire(oKey, PRESENCE_TTL_SECONDS)
          .exec();
        return { becameOnline: countBefore === 0 };
      }

      if (!memoryOrgMap.has(orgId)) {
        memoryOrgMap.set(orgId, new Map());
      }
      const users = memoryOrgMap.get(orgId);
      if (!users.has(uid)) {
        users.set(uid, new Set());
      }
      const sockets = users.get(uid);
      const becameOnline = sockets.size === 0;
      sockets.add(socketId);
      return { becameOnline };
    },

    async removeSocket({ organizationId, userId, socketId }) {
      const orgId = String(organizationId);
      const uid = String(userId);

      if (redisClient) {
        const uKey = redisUserKey(orgId, uid);
        const oKey = redisOrgOnlineKey(orgId);
        await redisClient.srem(uKey, socketId);
        const remaining = await redisClient.scard(uKey);
        if (remaining === 0) {
          await redisClient.multi().del(uKey).srem(oKey, uid).exec();
          return { becameOffline: true };
        }
        return { becameOffline: false };
      }

      const users = memoryOrgMap.get(orgId);
      const sockets = users?.get(uid);
      if (!sockets) return { becameOffline: false };
      sockets.delete(socketId);
      if (sockets.size === 0) {
        users.delete(uid);
        return { becameOffline: true };
      }
      return { becameOffline: false };
    },

    async listOnlineUserIds(organizationId) {
      const orgId = String(organizationId);
      if (redisClient) {
        return redisClient.smembers(redisOrgOnlineKey(orgId));
      }
      const users = memoryOrgMap.get(orgId);
      return users ? [...users.keys()] : [];
    },
  };
}
