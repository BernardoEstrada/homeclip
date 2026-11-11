import { Boxes, Layers, Settings, UserRound, UsersRound } from '@bernardoestrada/design-system/icons';
import { NavLink, Outlet } from 'react-router';

const tabs = [
  { to: 'clips', label: 'Clips', icon: Layers },
  { to: 'bundles', label: 'Bundles', icon: Boxes },
  { to: 'users', label: 'Users', icon: UserRound },
  { to: 'groups', label: 'Groups', icon: UsersRound },
  { to: 'settings', label: 'Settings', icon: Settings },
];

export function AdminLayout() {
  return (
    <div>
      <nav className="-mx-4 mb-5 overflow-x-auto px-4" aria-label="Admin sections">
        <div role="tablist" className="tabs tabs-box w-max">
          {tabs.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} role="tab" className={({ isActive }) => `tab gap-2 ${isActive ? 'tab-active' : ''}`}>
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </div>
      </nav>
      <Outlet />
    </div>
  );
}
