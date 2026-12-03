import { FlowArrowIcon, GearIcon, PlayCircleIcon, PlugIcon, SparkleIcon, SquaresFourIcon } from '@phosphor-icons/react';

/** Sidebar navigation. `ready` flips to true as each phase ships its page. */
export const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: SquaresFourIcon, ready: true },
  { href: '/workflows/builder', label: 'Builder', icon: SparkleIcon, ready: true },
  { href: '/workflows', label: 'Workflows', icon: FlowArrowIcon, ready: true },
  { href: '/executions', label: 'Executions', icon: PlayCircleIcon, ready: true },
  { href: '/integrations', label: 'Integrations', icon: PlugIcon, ready: true },
  { href: '/settings', label: 'Settings', icon: GearIcon, ready: false },
];

/** Agent badge colors (spec.md §10). */
export const AGENT_COLORS = {
  planner: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  execution: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
  validation: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  recovery: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  monitoring: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
};

export const PASSWORD_RULE = {
  test: (pw) => pw.length >= 8 && /[A-Za-z]/.test(pw) && /\d/.test(pw),
  message: 'At least 8 characters, with a letter and a number',
};

/** Only allow same-site relative redirects after login. */
export function safeNextPath(next) {
  if (typeof next !== 'string') return '/dashboard';
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/dashboard';
  return next;
}
