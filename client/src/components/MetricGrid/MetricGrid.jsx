import { CheckCircleIcon, FlowArrowIcon, PlayCircleIcon, PulseIcon } from '@phosphor-icons/react';
import MetricCard from './MetricCard';

/** Dashboard metrics from GET /api/workflows/dashboard. */
export default function MetricGrid({ data, loading }) {
  const ex = data?.executions;
  const metrics = [
    { label: 'Total workflows', value: data?.totalWorkflows ?? 0, icon: FlowArrowIcon, hint: data ? `${data.byStatus.draft} draft` : null },
    { label: 'Active workflows', value: data?.activeWorkflows ?? 0, icon: PulseIcon, hint: data ? `${data.byStatus.paused} paused` : null },
    { label: 'Executions today', value: ex?.today ?? 0, icon: PlayCircleIcon, hint: ex ? `${ex.total} all time` : null },
    {
      label: 'Success rate',
      value: ex?.successRate == null ? '—' : `${Math.round(ex.successRate * 100)}%`,
      icon: CheckCircleIcon,
      hint: ex?.successRate == null ? 'No finished runs yet' : `${ex.completed} completed, ${ex.failed} failed`,
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map((m) => (
        <MetricCard key={m.label} {...m} loading={loading} />
      ))}
    </div>
  );
}
