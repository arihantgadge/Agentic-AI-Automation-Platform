import Skeleton from '@/components/ui/Skeleton';

export default function MetricCard({ label, value, hint, icon: Icon, loading }) {
  return (
    <div className="rounded-2xl border border-peach bg-white shadow-card p-5 dark:border-stone-800 dark:bg-stone-900">
      <div className="flex items-center justify-between">
        <p className="text-sm text-stone-500">{label}</p>
        {Icon && (
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-500/10">
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      {loading ? <Skeleton className="mt-3 h-8 w-20" /> : <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>}
      {hint && !loading && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}
