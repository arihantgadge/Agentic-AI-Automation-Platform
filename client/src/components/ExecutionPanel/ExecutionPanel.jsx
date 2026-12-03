import { useEffect } from 'react';
import Link from 'next/link';
import { ArrowSquareOutIcon, CircleNotchIcon, XIcon } from '@phosphor-icons/react';
import ExecutionTimeline from '@/components/ExecutionTimeline/ExecutionTimeline';
import ExecutionControls from '@/components/ExecutionControls/ExecutionControls';
import { ExecutionStatusBadge } from '@/components/ui/Badge';
import { useExecutionStream } from '@/hooks/useExecutionStream';
import { isTerminal } from '@/services/executionApi';
import { useWorkflowStore } from '@/store/workflowStore';
import { formatDuration } from '@/utils/format';

/**
 * Bottom panel in the editor: live status, controls and agent timeline for one run.
 * Mirrors node states onto the canvas as colored rings while open.
 */
export default function ExecutionPanel({ executionId, onClose, onRetried }) {
  const { execution, events, refresh } = useExecutionStream(executionId);
  const { nodes, setRunStatuses } = useWorkflowStore();

  useEffect(() => {
    if (execution) setRunStatuses(execution.nodeStates);
  }, [execution, setRunStatuses]);

  // Clear the rings when the panel closes.
  useEffect(() => () => setRunStatuses({}), [setRunStatuses]);

  return (
    <section className="flex h-72 shrink-0 flex-col border-t border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900" aria-label="Execution">
      <div className="flex flex-wrap items-center gap-3 border-b border-stone-200 px-4 py-2 dark:border-stone-800">
        <h3 className="text-sm font-semibold">Run</h3>
        {execution ? (
          <>
            <ExecutionStatusBadge status={execution.status} />
            <span className="text-xs tabular-nums text-stone-500">
              {isTerminal(execution.status) ? formatDuration(execution.durationMs) : execution.currentNodeId ? `on ${nodes.find((n) => n.id === execution.currentNodeId)?.data.label || execution.currentNodeId}` : ''}
            </span>
            {execution.error?.code && (
              <span className="max-w-md truncate text-xs text-red-600" title={execution.error.message}>
                {execution.error.code}: {execution.error.message}
              </span>
            )}
          </>
        ) : (
          <CircleNotchIcon className="h-4 w-4 animate-spin text-brand-700" aria-label="Loading run" />
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <ExecutionControls execution={execution} onChange={refresh} onRetried={onRetried} />
          <Link href={`/executions/${executionId}`} className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800" title="Open execution details" aria-label="Open execution details">
            <ArrowSquareOutIcon className="h-4 w-4" />
          </Link>
          <button onClick={onClose} className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800" aria-label="Close run panel">
            <XIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        <ExecutionTimeline events={events} nodes={nodes} live={execution ? !isTerminal(execution.status) : true} />
      </div>
    </section>
  );
}
