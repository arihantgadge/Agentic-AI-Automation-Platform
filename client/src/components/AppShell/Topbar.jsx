import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { BellIcon, ListIcon, MoonIcon, SignOutIcon, SunIcon } from '@phosphor-icons/react';
import { useAuthStore } from '@/store/authStore';
import { useUiStore } from '@/store/uiStore';
import { useNotificationStore } from '@/store/notificationStore';
import { useSocket } from '@/hooks/useSocket';
import { disconnectSocket } from '@/services/socket';

export default function Topbar({ title }) {
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const { theme, toggleTheme, setSidebarOpen } = useUiStore();
  const { unread, setOpen: setNotificationsOpen, reset: resetNotifications } = useNotificationStore();
  const { connected } = useSocket();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const close = (e) => menuRef.current && !menuRef.current.contains(e.target) && setMenuOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const handleLogout = () => {
    disconnectSocket();
    resetNotifications();
    logout();
    router.replace('/login');
  };

  const initials = (user?.name || '?')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 bg-page/80 px-4 backdrop-blur-md dark:bg-[#131209]/80 sm:px-6 lg:px-8">
      <button
        className="rounded-md p-2 text-stone-500 hover:bg-stone-100 lg:hidden dark:hover:bg-stone-800"
        onClick={() => setSidebarOpen(true)}
        aria-label="Open navigation"
      >
        <ListIcon className="h-5 w-5" />
      </button>

      <h1 className="heading-6 truncate">{title}</h1>

      <div className="ml-auto flex items-center gap-1">
        <button
          onClick={toggleTheme}
          className="rounded-md p-2 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
        </button>

        <span
          className={`mr-1 hidden items-center gap-1.5 text-xs sm:inline-flex ${connected ? 'text-emerald-600' : 'text-stone-400'}`}
          title={connected ? 'Live updates connected' : 'Live updates disconnected; pages refresh by polling'}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-500' : 'bg-stone-300'}`} />
          {connected ? 'Live' : 'Offline'}
        </span>

        <button
          onClick={() => setNotificationsOpen(true)}
          className="relative rounded-md p-2 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <BellIcon className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>

        <div className="relative ml-1" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-stone-900 text-sm font-semibold text-white transition duration-300 ease-out hover:bg-stone-700 dark:bg-white dark:text-stone-900"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="User menu"
          >
            {initials}
          </button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-60 rounded-xl border border-stone-200 bg-white p-2 shadow-lg dark:border-stone-700 dark:bg-stone-900"
            >
              <div className="px-3 py-2">
                <p className="truncate text-sm font-medium">{user?.name}</p>
                <p className="truncate text-xs text-stone-500">{user?.email}</p>
                <span className="mt-2 inline-block rounded bg-stone-100 px-2 py-0.5 text-xs font-medium capitalize text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                  {user?.role}
                </span>
              </div>
              <button
                role="menuitem"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
              >
                <SignOutIcon className="h-4 w-4" /> Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
