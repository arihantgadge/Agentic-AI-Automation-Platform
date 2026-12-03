/**
 * Agentflow mark: an ink tile with an orange "A" node path. Same artwork as /favicon.svg.
 * tone="light" pins light-surface colors (used on the always-light landing page).
 */
export function LogoMark({ className = 'h-8 w-8', tone = 'auto' }) {
  const tile = tone === 'light' ? 'fill-stone-900' : 'fill-stone-900 dark:fill-white';
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" className={tile} />
      <path d="M9 21.5 15.2 10h1.6L23 21.5h-3.1l-1.3-2.5h-5.2l-1.3 2.5z" fill="#ff6900" />
      <circle cx="16" cy="16.4" r="1.6" className={tile} />
    </svg>
  );
}

export default function Logo({ size = 'h-8 w-8', className = '', tone = 'auto' }) {
  const text = tone === 'light' ? 'text-stone-900' : 'text-stone-900 dark:text-white';
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark className={size} tone={tone} />
      <span className={`title-3 tracking-tight ${text}`}>Agentflow</span>
    </span>
  );
}
