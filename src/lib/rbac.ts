export const USER_ROLES = [
  'USER',
  'SUPPORT',
  'VERIFICATION_OFFICER',
  'MODERATOR',
  'SUPER_ADMIN',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const ADMIN_ROLES: readonly UserRole[] = [
  'SUPPORT',
  'VERIFICATION_OFFICER',
  'MODERATOR',
  'SUPER_ADMIN',
];

export const PERMISSIONS = [
  'users.view',
  'users.suspend',
  'verification.review',
  'verification.grant',
  'verification.revoke',
  'listings.moderate',
  'jobs.moderate',
  'logistics.verify',
  'reports.manage',
  'appeals.manage',
  'promotions.manage',
  'disputes.manage',
  'payments.view',
  'audit.view',
  'admins.manage',
  'settings.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_RANK: Record<UserRole, number> = {
  USER: 0,
  SUPPORT: 1,
  VERIFICATION_OFFICER: 2,
  MODERATOR: 3,
  SUPER_ADMIN: 4,
};

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  USER: [],
  SUPPORT: ['users.view'],
  VERIFICATION_OFFICER: [
    'users.view',
    'verification.review',
    'verification.grant',
    'verification.revoke',
    'logistics.verify',
    'audit.view',
  ],
  MODERATOR: [
    'users.view',
    'users.suspend',
    'listings.moderate',
    'jobs.moderate',
    'reports.manage',
    'appeals.manage',
    'promotions.manage',
    'disputes.manage',
    'audit.view',
  ],
  SUPER_ADMIN: [...PERMISSIONS],
};

export const REAUTH_WINDOW_MS = 5 * 60 * 1000;

export function normalizeRole(raw: unknown): UserRole {
  if (typeof raw === 'string' && (USER_ROLES as readonly string[]).includes(raw)) {
    return raw as UserRole;
  }
  return 'USER';
}

export function getPermissionsForRole(role: UserRole): Permission[] {
  return [...ROLE_PERMISSIONS[normalizeRole(role)]];
}

export function hasPermission(role: UserRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[normalizeRole(role)].includes(permission);
}

export function hasAnyAdminAccess(role: UserRole | null | undefined): boolean {
  if (!role) return false;
  return normalizeRole(role) !== 'USER';
}

export function canActOnTargetRole(actorRole: UserRole, targetRole: UserRole): boolean {
  return ROLE_RANK[normalizeRole(actorRole)] > ROLE_RANK[normalizeRole(targetRole)];
}

export function getRoleLabel(role: UserRole): string {
  switch (normalizeRole(role)) {
    case 'SUPER_ADMIN':
      return 'Super Admin';
    case 'MODERATOR':
      return 'Moderator';
    case 'VERIFICATION_OFFICER':
      return 'Verification Officer';
    case 'SUPPORT':
      return 'Support Agent';
    default:
      return 'Member';
  }
}

export function isRecentReauthentication(
  lastReauthenticatedAt: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!lastReauthenticatedAt) return false;
  const parsed = Date.parse(lastReauthenticatedAt);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed <= REAUTH_WINDOW_MS;
}
