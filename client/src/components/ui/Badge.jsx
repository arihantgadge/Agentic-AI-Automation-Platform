const STATUS_STYLES = {
  draft: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300',
  active: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  paused: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  archived: 'bg-stone-100 text-stone-400 dark:bg-stone-800 dark:text-stone-500',
};

export function StatusBadge({ status }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[status] || STATUS_STYLES.draft}`}>
      {status}
    </span>
  );
}

const EXEC_STYLES = {
  PENDING: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300',
  RUNNING: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300',
  RETRYING: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  PAUSED: 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300',
  COMPLETED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  FAILED: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
  CANCELLED: 'bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400',
};

export function ExecutionStatusBadge({ status }) {
  const live = status === 'RUNNING' || status === 'RETRYING' || status === 'PENDING';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${EXEC_STYLES[status] || EXEC_STYLES.PENDING}`}>
      {live && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" aria-hidden />}
      {status ? status[0] + status.slice(1).toLowerCase() : '—'}
    </span>
  );
}

export function Tag({ children }) {
  return (
    <span className="inline-flex items-center rounded-md bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">
      {children}
    </span>
  );
}
