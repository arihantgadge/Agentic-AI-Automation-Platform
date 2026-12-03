import { CheckCircleIcon, InfoIcon, XCircleIcon, XIcon } from '@phosphor-icons/react';
import { useUiStore } from '@/store/uiStore';

const STYLES = {
  success: { icon: CheckCircleIcon, color: 'text-emerald-600' },
  error: { icon: XCircleIcon, color: 'text-red-600' },
  info: { icon: InfoIcon, color: 'text-brand-700' },
};

export default function Toaster() {
  const { toasts, dismissToast } = useUiStore();

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2" aria-live="polite">
      {toasts.map((t) => {
        const { icon: Icon, color } = STYLES[t.type] || STYLES.info;
        return (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-stone-200 bg-white p-3 text-sm shadow-lg dark:border-stone-700 dark:bg-stone-900"
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
            <p className="flex-1 text-stone-700 dark:text-stone-200">{t.message}</p>
            <button onClick={() => dismissToast(t.id)} className="text-stone-400 hover:text-stone-600" aria-label="Dismiss">
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
