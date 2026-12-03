import { CircleNotchIcon } from '@phosphor-icons/react';

const VARIANTS = {
  // Ink primary: white on #ff6900 fails AA contrast, so orange is the accent, not the button fill.
  primary:
    'bg-stone-900 text-white shadow-sm hover:bg-stone-800 active:scale-[0.98] disabled:bg-stone-900/50 dark:bg-white dark:text-stone-900 dark:hover:bg-stone-200 dark:disabled:bg-white/50',
  secondary:
    'bg-white text-stone-700 ring-1 ring-inset ring-stone-200 hover:bg-stone-50 dark:bg-stone-900 dark:text-stone-200 dark:ring-stone-700 dark:hover:bg-stone-800',
  ghost: 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800',
};

const SIZES = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-6 text-base',
};

export default function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  children,
  disabled,
  ...props
}) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition duration-300 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <CircleNotchIcon className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
