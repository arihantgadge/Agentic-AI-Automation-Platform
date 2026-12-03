import { useRouter } from 'next/router';
import Link from 'next/link';
import { ArrowLeftIcon, CircleNotchIcon, WarningIcon } from '@phosphor-icons/react';
import AppShell from '@/components/AppShell/AppShell';
import ProtectedRoute from '@/components/ProtectedRoute/ProtectedRoute';
import ExecutionTimeline from '@/components/ExecutionTimeline/ExecutionTimeline';
import ExecutionControls from '@/components/ExecutionControls/ExecutionControls';
import { ExecutionStatusBadge } from '@/components/ui/Badge';
import { useExecutionStream } from '@/hooks/useExecutionStream';
import { isTerminal } from '@/services/executionApi';
import { formatDuration, timeAgo } from '@/utils/format';

const STATE_STYLE = {
  success: 'text-emerald-600',
  failed: 'text-red-600',
  running: 'text-blue-600',
  skipped: 'text-stone-400',
  pending: 'text-stone-500',
};

function ExecutionDetail() {
  const router = useRouter();
  const { id } = router.query;
  const { execution, events, error, refresh } = useExecutionStream(id);

  if (error && !execution) {
    return (
      <AppShell title="Execution">
        <div className="py-16 text-center">
          <WarningIcon className="mx-auto h-8 w-8 text-amber-500" />
          <p className="mt-3 text-sm text-stone-500">{error}</p>
        </div>
      </AppShell>
    );
  }
  if (!execution) {
    return (
      <AppShell title="Execution">
        <div className="flex justify-center py-16"><CircleNotchIcon className="h-6 w-6 animate-spin text-brand-700" aria-label="Loading" /></div>
      </AppShell>
    );
  }

  const nodes = execution.workflowSnapshot?.nodes || [];
  const plan = execution.plan?.length ? execution.plan : nodes.map((n) => n.id);
  const card = 'rounded-2xl border border-peach bg-white shadow-card p-5 dark:border-stone-800 dark:bg-stone-900';

  return (
    <AppShell title={execution.workflowName || 'Execution'}>
      <Link href="/executions" className="inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-700"><ArrowLeftIcon className="h-4 w-4" /> Executions</Link>

      <div className={`${card} mt-3 flex flex-wrap items-center gap-x-6 gap-y-3`}>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{execution.workflowName}</h2>
          <p className="text-xs text-stone-500">
            Started {timeAgo(execution.startedAt || execution.createdAt)} · {execution.triggeredBy} · v{execution.workflowSnapshot?.version}
            {execution.workflow && <> · <Link href={`/workflows/${execution.workflow}`} className="text-brand-700 hover:underline">open workflow</Link></>}
          </p>
        </div>
        <ExecutionStatusBadge status={execution.status} />
        <dl className="flex gap-5 text-xs">
          <div><dt className="text-stone-500">Duration</dt><dd className="font-medium tabular-nums">{formatDuration(execution.durationMs)}</dd></div>
          <div><dt className="text-stone-500">Retries</dt><dd className="font-medium tabular-nums">{execution.retryCount}</dd></div>
          <div><dt className="text-stone-500">Planner confidence</dt><dd className="font-medium tabular-nums">{execution.plannerConfidence == null ? '—' : `${Math.round(execution.plannerConfidence * 100)}%`}</dd></div>
          <div><dt className="text-stone-500">LangGraph</dt><dd className="font-medium">{execution.langGraph || '—'}</dd></div>
        </dl>
        <div className="ml-auto">
          <ExecutionControls execution={execution} onChange={refresh} onRetried={(e) => router.push(`/executions/${e.id}`)} />
        </div>
      </div>

      {execution.error?.code && (
        <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          <p className="font-semibold">{execution.error.code}{execution.error.classification ? ` · ${execution.error.classification}` : ''}</p>
          <p className="mt-1">{execution.error.message}</p>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className={card}>
          <h3 className="text-sm font-semibold">Steps</h3>
          <ol className="mt-3 space-y-2">
            {plan.map((nodeId, i) => {
              const node = nodes.find((n) => n.id === nodeId);
              const st = execution.nodeStates?.[nodeId];
              return (
                <li key={nodeId} className="flex items-center gap-2 text-sm">
                  <span className="w-5 text-right text-xs tabular-nums text-stone-400">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{node?.data?.label || nodeId}</span>
                  <span className={`text-xs capitalize ${STATE_STYLE[st?.status] || 'text-stone-400'}`}>{st?.status || 'waiting'}</span>
                  {st?.durationMs != null && <span className="text-xs tabular-nums text-stone-400">{formatDuration(st.durationMs)}</span>}
                </li>
              );
            })}
          </ol>
          {execution.output && (
            <>
              <h3 className="mt-5 text-sm font-semibold">Output</h3>
              <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-stone-50 p-2 text-[11px] dark:bg-stone-800/60">{JSON.stringify(execution.output, null, 2)}</pre>
            </>
          )}
        </section>

        <section className={`${card} lg:col-span-2`}>
          <h3 className="mb-3 text-sm font-semibold">Agent timeline</h3>
          <ExecutionTimeline events={events} nodes={nodes} live={!isTerminal(execution.status)} />
        </section>
      </div>
    </AppShell>
  );
}

export default function ExecutionDetailPage() {
  return (
    <ProtectedRoute>
      <ExecutionDetail />
    </ProtectedRoute>
  );
}
