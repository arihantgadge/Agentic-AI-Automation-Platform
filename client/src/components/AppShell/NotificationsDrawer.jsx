import { useEffect } from 'react';
import Link from 'next/link';
import { BellSlashIcon, CheckCircleIcon, ChecksIcon, InfoIcon, KeyIcon, WarningIcon, XCircleIcon, XIcon } from '@phosphor-icons/react';
import { useNotificationStore } from '@/store/notificationStore';
import { timeAgo } from '@/utils/format';

const TYPE_STYLE = {
  'execution.completed': { icon: CheckCircleIcon, cls: 'text-emerald-600' },
  'execution.failed': { icon: XCircleIcon, cls: 'text-red-600' },
  'execution.escalated': { icon: WarningIcon, cls: 'text-amber-600' },
  'integration.expired': { icon: KeyIcon, cls: 'text-amber-600' },
};

function hrefFor(n) {
  if (n.execution) return `/executions/${n.execution}`;
  if (n.type === 'integration.expired') return '/integrations';
  if (n.workflow) return `/workflows/${n.workflow}`;
  return null;
}

/** Slide-over list of notifications, opened from the bell in the top bar. */
export default function NotificationsDrawer() {
  const { open, setOpen, items, unread, loaded, markRead, markAllRead } = useNotificationStore();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-stone-900/30" onClick={() => setOpen(false)} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
        className="absolute inset-y-0 right-0 flex w-full max-w-sm flex-col border-l border-stone-200 bg-white shadow-xl dark:border-stone-800 dark:bg-stone-900"
      >
        <div className="flex items-center gap-2 border-b border-stone-200 px-4 py-3 dark:border-stone-800">
          <h2 className="font-semibold">Notifications</h2>
          {unread > 0 && <span className="rounded-full bg-brand-100 px-1.5 text-xs font-semibold text-brand-800">{unread}</span>}
          <div className="ml-auto flex items-center gap-1">
            {unread > 0 && (
              <button onClick={markAllRead} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800">
                <ChecksIcon className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
            <button onClick={() => setOpen(false)} className="rounded-md p-1 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800" aria-label="Close notifications">
              <XIcon className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {!loaded ? (
            <p className="p-6 text-center text-sm text-stone-500">Loading…</p>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center p-10 text-center text-sm text-stone-500">
              <BellSlashIcon className="mb-2 h-6 w-6" />
              No notifications yet. Finished, failed and escalated runs show up here.
            </div>
          ) : (
            <ul className="divide-y divide-stone-100 dark:divide-stone-800">
              {items.map((n) => {
                const { icon: Icon, cls } = TYPE_STYLE[n.type] || { icon: InfoIcon, cls: 'text-brand-700' };
                const href = hrefFor(n);
                const body = (
                  <div className={`flex gap-3 px-4 py-3 ${n.read ? '' : 'bg-brand-50/50 dark:bg-brand-500/5'}`}>
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${cls}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{n.title}</p>
                      {n.message && <p className="mt-0.5 line-clamp-2 text-xs text-stone-500">{n.message}</p>}
                      <p className="mt-1 text-[11px] text-stone-400">{timeAgo(n.createdAt)}</p>
                    </div>
                    {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-label="Unread" />}
                  </div>
                );
                return (
                  <li key={n.id}>
                    {href ? (
                      <Link
                        href={href}
                        onClick={() => {
                          markRead(n.id);
                          setOpen(false);
                        }}
                        className="block hover:bg-stone-50 dark:hover:bg-stone-800/50"
                      >
                        {body}
                      </Link>
                    ) : (
                      <button type="button" onClick={() => markRead(n.id)} className="block w-full text-left hover:bg-stone-50 dark:hover:bg-stone-800/50">
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
