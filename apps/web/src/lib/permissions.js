/**
 * Mirrors backend PBAC role-to-permission mapping strictly for UI presentation
 * (e.g., hiding unavailable navigation items). Backend enforcement remains authoritative.
 */
export const PERMISSIONS = {
  ORG_DELETE: 'org:delete',
  ORG_UPDATE_SETTINGS: 'org:update_settings',
  MEMBER_INVITE: 'member:invite',
  MEMBER_REMOVE: 'member:remove',
  MEMBER_READ_DIRECTORY: 'member:read_directory',
  TEAM_CREATE: 'team:create',
  TEAM_MANAGE: 'team:manage',
  PROJECT_CREATE: 'project:create',
  PROJECT_ARCHIVE: 'project:archive',
  PROJECT_UPDATE: 'project:update',
  PROJECT_MANAGE_MEMBERS: 'project:manage_members',
  PROJECT_READ: 'project:read',
  TASK_CREATE: 'task:create',
  TASK_UPDATE: 'task:update',
  TASK_DELETE: 'task:delete',
  TASK_BULK_UPDATE: 'task:bulk_update',
};

const ALL = Object.values(PERMISSIONS);

const ROLE_MAP = {
  OWNER: new Set(ALL),
  ADMIN: new Set(ALL.filter((p) => p !== PERMISSIONS.ORG_DELETE)),
  PROJECT_MANAGER: new Set([
    PERMISSIONS.MEMBER_READ_DIRECTORY,
    PERMISSIONS.TEAM_CREATE,
    PERMISSIONS.TEAM_MANAGE,
    PERMISSIONS.PROJECT_CREATE,
    PERMISSIONS.PROJECT_ARCHIVE,
    PERMISSIONS.PROJECT_UPDATE,
    PERMISSIONS.PROJECT_MANAGE_MEMBERS,
    PERMISSIONS.PROJECT_READ,
    PERMISSIONS.TASK_CREATE,
    PERMISSIONS.TASK_UPDATE,
    PERMISSIONS.TASK_DELETE,
    PERMISSIONS.TASK_BULK_UPDATE,
  ]),
  TEAM_LEAD: new Set([
    PERMISSIONS.MEMBER_READ_DIRECTORY,
    PERMISSIONS.TEAM_MANAGE,
    PERMISSIONS.PROJECT_READ,
    PERMISSIONS.TASK_CREATE,
    PERMISSIONS.TASK_UPDATE,
    PERMISSIONS.TASK_DELETE,
    PERMISSIONS.TASK_BULK_UPDATE,
  ]),
  EMPLOYEE: new Set([
    PERMISSIONS.MEMBER_READ_DIRECTORY,
    PERMISSIONS.PROJECT_READ,
    PERMISSIONS.TASK_CREATE,
    PERMISSIONS.TASK_UPDATE,
    PERMISSIONS.TASK_DELETE,
  ]),
  GUEST: new Set([
    PERMISSIONS.PROJECT_READ,
    PERMISSIONS.TASK_CREATE,
    PERMISSIONS.TASK_UPDATE,
  ]),
};

export function hasRolePermission(role, permission) {
  return ROLE_MAP[role]?.has(permission) ?? false;
}

export const ROLE_LABELS = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  PROJECT_MANAGER: 'Project Manager',
  TEAM_LEAD: 'Team Lead',
  EMPLOYEE: 'Employee',
  GUEST: 'Guest',
};
