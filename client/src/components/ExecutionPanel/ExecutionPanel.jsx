import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowSquareOutIcon, CaretDownIcon, CircleNotchIcon, XIcon } from '@phosphor-icons/react';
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
 * Every run opens with the full timeline; collapsing it leaves only the status bar.
 */
export default function ExecutionPanel({ executionId, onClose, onRetried, onToggle }) {
  const { execution, events, refresh } = useExecutionStream(executionId);
  const { nodes, setRunStatuses } = useWorkflowStore();
  const [collapsed, setCollapsed] = useState(false);
  const running = execution ? !isTerminal(execution.status) : true;

  useEffect(() => {
    if (execution) setRunStatuses(execution.nodeStates);
  }, [execution, setRunStatuses]);

  // Clear the rings when the panel closes.
  useEffect(() => () => setRunStatuses({}), [setRunStatuses]);

  return (
    <section className={`flex shrink-0 flex-col border-t border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900 ${collapsed ? '' : 'h-72'}`} aria-label="Execution">
      <div className={`flex flex-wrap items-center gap-3 border-stone-200 px-4 py-2 dark:border-stone-800 ${collapsed ? '' : 'border-b'}`}>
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
          <button
            onClick={() => {
              setCollapsed((c) => !c);
              onToggle?.();
            }}
            className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
            title={collapsed ? 'Show run steps' : 'Hide run steps'}
            aria-label={collapsed ? 'Show run steps' : 'Hide run steps'}
            aria-expanded={!collapsed}
          >
            <CaretDownIcon className={`h-4 w-4 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
          </button>
          <Link href={`/executions/${executionId}`} className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800" title="Open execution details" aria-label="Open execution details">
            <ArrowSquareOutIcon className="h-4 w-4" />
          </Link>
          <button onClick={onClose} className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800" aria-label="Close run panel">
            <XIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto px-4 py-2 ${collapsed ? 'hidden' : ''}`}>
        {/* Turning live back on when expanded scrolls the timeline to the newest event. */}
        <ExecutionTimeline events={events} nodes={nodes} live={running && !collapsed} />
      </div>
    </section>
  );
}
