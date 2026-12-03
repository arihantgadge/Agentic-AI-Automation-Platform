import Link from 'next/link';
import { useRouter } from 'next/router';
import { XIcon } from '@phosphor-icons/react';
import Logo from '@/components/Logo/Logo';
import { NAV_ITEMS } from '@/utils/constants';
import { useUiStore } from '@/store/uiStore';

function isActive(pathname, href) {
  if (href === '/workflows') return pathname === '/workflows' || pathname === '/workflows/[id]';
  if (href === '/workflows/builder') return pathname === '/workflows/builder';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function Sidebar() {
  const { pathname } = useRouter();
  const { sidebarOpen, setSidebarOpen } = useUiStore();

  return (
    <>
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-stone-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-page transition-transform duration-500 ease-out dark:bg-[#131209] lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <Link href="/dashboard" aria-label="Agentflow dashboard">
            <Logo />
          </Link>
          <button
            className="rounded-md p-1 text-stone-500 hover:bg-stone-100 lg:hidden dark:hover:bg-stone-800"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <XIcon className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {NAV_ITEMS.map(({ href, label, icon: Icon, ready }) => {
            const active = isActive(pathname, href);
            const base = 'title-4 flex items-center gap-3 rounded-xl px-3 py-2 transition duration-300 ease-out';
            if (!ready) {
              return (
                <span key={href} className={`${base} cursor-not-allowed text-stone-400 dark:text-stone-600`}>
                  <Icon className="h-4 w-4" />
                  {label}
                  <span className="ml-auto rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-400 dark:bg-stone-800">
                    Soon
                  </span>
                </span>
              );
            }
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setSidebarOpen(false)}
                className={`${base} ${
                  active
                    ? 'bg-white text-stone-900 shadow-card dark:bg-stone-800 dark:text-white'
                    : 'text-stone-600 hover:bg-white/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800/60 dark:hover:text-white'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-brand-500' : ''}`} />
                {label}
              </Link>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
