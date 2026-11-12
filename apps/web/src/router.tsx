import { Loading } from '@bernardoestrada/design-system';
import { lazy, type ReactNode, Suspense } from 'react';
import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router';
import { Layout } from './components/Layout';
import { useMe } from './lib/queries';
import { ChangePasswordPage, LoginPage } from './routes/AuthPages';
import { HomePage } from './routes/HomePage';
import { SettingsPage as AccountSettingsPage } from './routes/SettingsPage';

// The admin area (icon editor, tables) loads on demand; family members never download it.
const AdminLayout = lazy(() => import('./routes/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const ClipsPage = lazy(() => import('./routes/admin/ClipsPage').then((m) => ({ default: m.ClipsPage })));
const BundlesPage = lazy(() => import('./routes/admin/BundlesPage').then((m) => ({ default: m.BundlesPage })));
const UsersPage = lazy(() => import('./routes/admin/UsersPage').then((m) => ({ default: m.UsersPage })));
const GroupsPage = lazy(() => import('./routes/admin/GroupsPage').then((m) => ({ default: m.GroupsPage })));
const SettingsPage = lazy(() => import('./routes/admin/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const page = (node: ReactNode) => <Suspense fallback={<FullScreenLoading />}>{node}</Suspense>;

function FullScreenLoading() {
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <Loading size="lg" />
    </div>
  );
}

/** Signed-in only; users with a temporary password go to /change-password first. */
function RequireAuth({ admin = false }: { admin?: boolean }) {
  const me = useMe();
  const location = useLocation();
  if (me.isLoading) return <FullScreenLoading />;
  if (!me.data) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (me.data.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (admin && !me.data.isAdmin) return <Navigate to="/" replace />;
  return <Outlet />;
}

function NotFound() {
  return (
    <div className="py-20 text-center">
      <h1 className="text-2xl font-bold">Not found</h1>
      <a href="/" className="link mt-2 inline-block">
        Go home
      </a>
    </div>
  );
}

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/change-password', element: <ChangePasswordPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: '/settings', element: <AccountSettingsPage /> },
          {
            path: '/admin',
            element: <RequireAuth admin />,
            children: [
              {
                element: page(<AdminLayout />),
                children: [
                  { index: true, element: <Navigate to="/admin/clips" replace /> },
                  { path: 'clips', element: page(<ClipsPage />) },
                  { path: 'bundles', element: page(<BundlesPage />) },
                  { path: 'users', element: page(<UsersPage />) },
                  { path: 'groups', element: page(<GroupsPage />) },
                  { path: 'settings', element: page(<SettingsPage />) },
                ],
              },
            ],
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);
