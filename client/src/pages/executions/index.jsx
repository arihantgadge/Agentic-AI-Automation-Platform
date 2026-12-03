import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CaretLeftIcon, CaretRightIcon, PlayCircleIcon } from '@phosphor-icons/react';
import AppShell from '@/components/AppShell/AppShell';
import ProtectedRoute from '@/components/ProtectedRoute/ProtectedRoute';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { ExecutionStatusBadge } from '@/components/ui/Badge';
import { executionApi, isTerminal } from '@/services/executionApi';
import { getErrorMessage } from '@/services/api';
import { formatDuration, timeAgo } from '@/utils/format';
import { useSocket } from '@/hooks/useSocket';

const STATUSES = ['PENDING', 'RUNNING', 'RETRYING', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED'];
const selectCls = 'h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-sm dark:border-stone-700 dark:bg-stone-900';

function ExecutionsList() {
  const [status, setStatus] = useState('');
  const [workflowId, setWorkflowId] = useState('');
  const [sort, setSort] = useState('-createdAt');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await executionApi.list({ status: status || undefined, workflowId: workflowId || undefined, sort, page, limit: 20 }));
      setError('');
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, [status, workflowId, sort, page]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setPage(1), [status, workflowId, sort]);

  // Live: reload when any of the user's runs changes status (coalesced).
  const { socket, connected } = useSocket();
  useEffect(() => {
    if (!socket) return undefined;
    let timer;
    const onStatus = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 300);
    };
    socket.on('execution:status', onStatus);
    return () => {
      clearTimeout(timer);
      socket.off('execution:status', onStatus);
    };
  }, [socket, load]);

  // Fallback: poll while disconnected and something is still running.
  useEffect(() => {
    if (connected || !data?.items.some((e) => !isTerminal(e.status))) return undefined;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [connected, data, load]);

  return (
    <AppShell title="Executions">
      <div className="flex flex-wrap gap-2">
        <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}
        </select>
        <select aria-label="Filter by workflow" value={workflowId} onChange={(e) => setWorkflowId(e.target.value)} className={selectCls}>
          <option value="">All workflows</option>
          {(data?.meta.workflows || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} className={selectCls}>
          <option value="-createdAt">Newest first</option>
          <option value="createdAt">Oldest first</option>
          <option value="-durationMs">Longest first</option>
          <option value="durationMs">Shortest first</option>
        </select>
      </div>

      <div className="mt-6">
        {error ? (
          <EmptyState icon={PlayCircleIcon} title="Could not load executions" message={error} action={<Button variant="secondary" onClick={load}>Try again</Button>} />
        ) : !data ? (
          Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="mb-2 h-14 rounded-xl" />)
        ) : data.items.length === 0 ? (
          <EmptyState icon={PlayCircleIcon} title="No executions yet" message="Open a workflow and press Run to start one." action={<Link href="/workflows" className="text-sm font-medium text-brand-700 hover:underline">Go to workflows</Link>} />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-peach bg-white shadow-card dark:border-stone-800 dark:bg-stone-900">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-stone-200 text-left text-xs text-stone-500 dark:border-stone-800">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Workflow</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Started</th>
                    <th className="px-4 py-2.5 font-medium">Duration</th>
                    <th className="px-4 py-2.5 font-medium">Retries</th>
                    <th className="px-4 py-2.5 font-medium">Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {data.items.map((e) => (
                    <tr key={e.id} className="hover:bg-stone-50 dark:hover:bg-stone-800/50">
                      <td className="px-4 py-3">
                        <Link href={`/executions/${e.id}`} className="font-medium hover:text-brand-800 dark:hover:text-brand-100">{e.workflowName || 'Deleted workflow'}</Link>
                        <p className="text-xs text-stone-400">v{e.workflowSnapshot?.version ?? ''} · {e.triggeredBy}</p>
                      </td>
                      <td className="px-4 py-3"><ExecutionStatusBadge status={e.status} /></td>
                      <td className="whitespace-nowrap px-4 py-3 text-stone-500">{timeAgo(e.createdAt)}</td>
                      <td className="px-4 py-3 tabular-nums text-stone-500">{formatDuration(e.durationMs)}</td>
                      <td className="px-4 py-3 tabular-nums text-stone-500">{e.retryCount}</td>
                      <td className="max-w-xs truncate px-4 py-3 text-xs text-red-600" title={e.error?.message || ''}>{e.error?.code || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {data && data.meta.totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm text-stone-500">
            <span>{data.meta.total} executions · page {data.meta.page} of {data.meta.totalPages}</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><CaretLeftIcon className="h-4 w-4" /> Prev</Button>
              <Button variant="secondary" size="sm" disabled={page >= data.meta.totalPages} onClick={() => setPage((p) => p + 1)}>Next <CaretRightIcon className="h-4 w-4" /></Button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function ExecutionsPage() {
  return (
    <ProtectedRoute>
      <ExecutionsList />
    </ProtectedRoute>
  );
}
