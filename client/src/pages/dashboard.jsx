import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRightIcon, DatabaseIcon, FlowArrowIcon, HardDrivesIcon, PlayCircleIcon, PlusIcon, PulseIcon, SparkleIcon } from '@phosphor-icons/react';
import AppShell from '@/components/AppShell/AppShell';
import ProtectedRoute from '@/components/ProtectedRoute/ProtectedRoute';
import MetricGrid from '@/components/MetricGrid/MetricGrid';
import LiveActivityFeed from '@/components/LiveActivityFeed/LiveActivityFeed';
import { useSocket } from '@/hooks/useSocket';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import { ExecutionStatusBadge, StatusBadge } from '@/components/ui/Badge';
import { authApi } from '@/services/authApi';
import { workflowApi } from '@/services/workflowApi';
import { getErrorMessage } from '@/services/api';
import { useAuthStore } from '@/store/authStore';
import { formatDuration, timeAgo } from '@/utils/format';

const card = 'rounded-2xl border border-peach bg-white shadow-card p-6 dark:border-stone-800 dark:bg-stone-900';

function StatusRow({ icon: Icon, label, value }) {
  const ok = /enabled|configured|mongodb|in-memory|ok/i.test(value) && !/missing|invalid/i.test(value);
  return (
    <div className="flex items-center gap-3 py-2.5">
      <Icon className="h-4 w-4 text-stone-400" />
      <span className="text-sm text-stone-600 dark:text-stone-300">{label}</span>
      <span
        className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${
          ok
            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
            : 'bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400'
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function Dashboard() {
  const user = useAuthStore((s) => s.user);
  const [metrics, setMetrics] = useState(null);
  const [metricsError, setMetricsError] = useState('');
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');

  const { socket } = useSocket();

  const loadMetrics = useCallback(
    () => workflowApi.dashboard().then(setMetrics).catch((err) => setMetricsError(getErrorMessage(err))),
    []
  );

  useEffect(() => {
    loadMetrics();
    authApi.health().then(setHealth).catch((err) => setHealthError(getErrorMessage(err)));
  }, [loadMetrics]);

  // Refresh metrics and recent runs when any run starts or finishes.
  useEffect(() => {
    if (!socket) return undefined;
    let timer;
    const onStatus = (s) => {
      if (!['PENDING', 'COMPLETED', 'FAILED', 'CANCELLED'].includes(s.status)) return;
      clearTimeout(timer);
      timer = setTimeout(loadMetrics, 400);
    };
    socket.on('execution:status', onStatus);
    return () => {
      clearTimeout(timer);
      socket.off('execution:status', onStatus);
    };
  }, [socket, loadMetrics]);

  return (
    <AppShell title="Dashboard">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="body-6 text-stone-500">Welcome back</p>
          <h2 className="heading-4 mt-1">{user?.name}</h2>
        </div>
        <div className="mt-3 flex gap-2 self-start sm:mt-0">
          <Link href="/workflows?new=1" className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-stone-700 ring-1 ring-inset ring-stone-200 hover:bg-white dark:text-stone-200 dark:ring-stone-700 dark:hover:bg-stone-900">
            <PlusIcon className="h-4 w-4" /> Blank workflow
          </Link>
          <Link href="/workflows/builder" className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition duration-300 ease-out hover:bg-stone-800 active:scale-[0.98] dark:bg-white dark:text-stone-900">
            <SparkleIcon className="h-4 w-4" /> Generate with AI
          </Link>
        </div>
      </div>

      <div className="mt-6">
        {metricsError ? <p className="text-sm text-red-600">{metricsError}</p> : <MetricGrid data={metrics} loading={!metrics} />}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={`${card} lg:col-span-2`}>
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <FlowArrowIcon className="h-4 w-4 text-brand-700" /> Recent workflows
            </h3>
            <Link href="/workflows" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
              View all <ArrowRightIcon className="h-3 w-3" />
            </Link>
          </div>
          <div className="mt-3">
            {!metrics ? (
              Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="my-3 h-10" />)
            ) : metrics.recentWorkflows.length === 0 ? (
              <EmptyState
                icon={FlowArrowIcon}
                title="No workflows yet"
                message="Create a workflow to see it here."
                action={
                  <Link href="/workflows?new=1" className="text-sm font-medium text-brand-700 hover:underline">
                    Create your first workflow
                  </Link>
                }
              />
            ) : (
              <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                {metrics.recentWorkflows.map((wf) => (
                  <li key={wf.id}>
                    <Link href={`/workflows/${wf.id}`} className="flex items-center gap-3 py-3 hover:text-brand-800 dark:hover:text-brand-100">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{wf.name}</span>
                        <span className="block text-xs text-stone-500">
                          {wf.nodeCount} nodes · v{wf.version} · updated {timeAgo(wf.updatedAt)}
                        </span>
                      </span>
                      <StatusBadge status={wf.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className={card}>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <PulseIcon className="h-4 w-4 text-brand-700" /> Platform status
          </h3>
          <div className="mt-3 divide-y divide-stone-100 dark:divide-stone-800">
            {healthError ? (
              <p className="py-2 text-sm text-red-600">{healthError}</p>
            ) : !health ? (
              Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="my-3 h-5" />)
            ) : (
              <>
                <StatusRow icon={HardDrivesIcon} label="API" value={health.status} />
                <StatusRow icon={DatabaseIcon} label="Database" value={health.services.mongo} />
                <StatusRow icon={DatabaseIcon} label="Queue (Redis)" value={health.services.redis} />
                <StatusRow icon={SparkleIcon} label="OpenRouter" value={health.services.openrouter} />
                <StatusRow icon={SparkleIcon} label="Gemini" value={health.services.gemini} />
              </>
            )}
          </div>
        </section>

        <section className={`${card} lg:col-span-2`}>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <SparkleIcon className="h-4 w-4 text-brand-700" /> AI agent activity
          </h3>
          <div className="mt-3">
            <LiveActivityFeed />
          </div>
        </section>

        <section className={card}>
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <PlayCircleIcon className="h-4 w-4 text-brand-700" /> Recent executions
            </h3>
            <Link href="/executions" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
              View all <ArrowRightIcon className="h-3 w-3" />
            </Link>
          </div>
          <div className="mt-3">
            {!metrics ? (
              Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="my-3 h-10" />)
            ) : metrics.recentExecutions.length === 0 ? (
              <EmptyState icon={PlayCircleIcon} title="No executions yet" message="Open a workflow and press Run. Each run's agent activity shows up here." />
            ) : (
              <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                {metrics.recentExecutions.map((ex) => (
                  <li key={ex.id}>
                    <Link href={`/executions/${ex.id}`} className="flex items-center gap-3 py-3 hover:text-brand-800 dark:hover:text-brand-100">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{ex.workflowName || 'Deleted workflow'}</span>
                        <span className="block truncate text-xs text-stone-500">
                          {timeAgo(ex.createdAt)} · {formatDuration(ex.durationMs)}
                          {ex.error?.code ? ` · ${ex.error.code}` : ''}
                        </span>
                      </span>
                      <ExecutionStatusBadge status={ex.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}

export default function DashboardPage() {
  return (
    <ProtectedRoute>
      <Dashboard />
    </ProtectedRoute>
  );
}
