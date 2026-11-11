import type { AdminUser, BundleView, Catalog, ClipView, GroupView, Me, MetaInfo, Settings, SubjectGrants } from '@homeclip/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export const keys = {
  meta: ['meta'] as const,
  me: ['me'] as const,
  catalog: ['catalog'] as const,
  clips: ['admin', 'clips'] as const,
  bundles: ['admin', 'bundles'] as const,
  users: ['admin', 'users'] as const,
  groups: ['admin', 'groups'] as const,
  settings: ['admin', 'settings'] as const,
  access: (type: 'clips' | 'bundles', id: string) => ['admin', type, id, 'access'] as const,
  grants: (type: 'users' | 'groups', id: string) => ['admin', type, id, 'grants'] as const,
  userCatalog: (id: string) => ['admin', 'users', id, 'catalog'] as const,
};

export const useMeta = () => useQuery({ queryKey: keys.meta, queryFn: () => api<MetaInfo>('/meta'), staleTime: 5 * 60_000 });

export const useMe = () =>
  useQuery({ queryKey: keys.me, queryFn: async () => (await api<{ user: Me | null }>('/auth/me')).user, staleTime: 60_000 });

export const useCatalog = () => useQuery({ queryKey: keys.catalog, queryFn: () => api<Catalog>('/me/catalog') });

export const useClips = () => useQuery({ queryKey: keys.clips, queryFn: () => api<ClipView[]>('/admin/clips') });
export const useBundles = () => useQuery({ queryKey: keys.bundles, queryFn: () => api<BundleView[]>('/admin/bundles') });
export const useUsers = () => useQuery({ queryKey: keys.users, queryFn: () => api<AdminUser[]>('/admin/users') });
export const useGroups = () => useQuery({ queryKey: keys.groups, queryFn: () => api<GroupView[]>('/admin/groups') });
export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: () => api<Settings>('/admin/settings') });

export type Access = { userIds: string[]; groupIds: string[] };
export const useAccess = (type: 'clips' | 'bundles', id: string | null) =>
  useQuery({
    queryKey: keys.access(type, id ?? 'new'),
    queryFn: () => api<Access>(`/admin/${type}/${id}/access`),
    enabled: !!id,
  });

export const useSubjectGrants = (type: 'users' | 'groups', id: string | null) =>
  useQuery({
    queryKey: keys.grants(type, id ?? 'new'),
    queryFn: () => api<SubjectGrants>(`/admin/${type}/${id}/grants`),
    enabled: !!id,
  });
