import { Dropdown } from '@bernardoestrada/design-system';
import { Home, KeyRound, LogOut, Monitor, Moon, Shield, Sun } from '@bernardoestrada/design-system/icons';
import { Appearance } from '@bernardoestrada/design-system';
import { useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { api } from '../lib/api';
import { keys, useMe, useMeta } from '../lib/queries';
import { useTheme } from '../lib/theme';

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5 lg:py-8">
        <Outlet />
      </main>
    </div>
  );
}

const nextAppearance: Record<Appearance, Appearance> = {
  [Appearance.SYSTEM]: Appearance.LIGHT,
  [Appearance.LIGHT]: Appearance.DARK,
  [Appearance.DARK]: Appearance.SYSTEM,
};

function Navbar() {
  const me = useMe();
  const meta = useMeta();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const theme = useTheme();
  const user = me.data;

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' });
    qc.clear();
    navigate('/login');
  };

  const AppearanceIcon = theme.appearance === Appearance.LIGHT ? Sun : theme.appearance === Appearance.DARK ? Moon : Monitor;
  const navClass = ({ isActive }: { isActive: boolean }) => `btn btn-sm btn-ghost ${isActive ? 'btn-active' : ''}`;

  return (
    <header className="navbar sticky top-0 z-30 gap-2 border-b border-base-300 bg-base-100/90 px-3 backdrop-blur lg:px-6">
      <Link to="/" className="flex flex-1 items-center gap-2 text-lg font-bold tracking-tight">
        <img src="/_app/favicon.svg" alt="" className="size-7" />
        {meta.data?.serviceName}
      </Link>
      {user && (
        <nav className="flex flex-none items-center gap-1">
          {user.isAdmin && (
            <>
              <NavLink to="/" end className={navClass}>
                <Home className="size-4" />
                <span className="hidden sm:inline">My clips</span>
              </NavLink>
              <NavLink to="/admin" className={navClass}>
                <Shield className="size-4" />
                <span className="hidden sm:inline">Admin</span>
              </NavLink>
            </>
          )}
          <Dropdown
            align="end"
            triggerVariant="ghost"
            triggerClassName="btn-sm"
            trigger={<Avatar name={user.displayName} />}
            items={[
              { label: <span className="font-semibold">{user.displayName}</span>, disabled: true },
              {
                label: `Theme: ${theme.appearance}`,
                icon: <AppearanceIcon className="size-4" />,
                onSelect: () => theme.setAppearance(nextAppearance[theme.appearance]),
              },
              { label: 'Change password', icon: <KeyRound className="size-4" />, onSelect: () => navigate('/change-password') },
              { label: 'Sign out', icon: <LogOut className="size-4" />, onSelect: () => void logout().then(() => qc.removeQueries({ queryKey: keys.me })) },
            ]}
          />
        </nav>
      )}
    </header>
  );
}

export function Avatar({ name, size = 'sm' }: { name: string; size?: 'xs' | 'sm' }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const dims = size === 'xs' ? 'size-6 text-[10px]' : 'size-8 text-xs';
  return (
    <span className="avatar avatar-placeholder" title={name}>
      <span className={`grid place-items-center rounded-full bg-neutral text-neutral-content ${dims}`}>
        <span className="leading-none">{initials || '?'}</span>
      </span>
    </span>
  );
}
