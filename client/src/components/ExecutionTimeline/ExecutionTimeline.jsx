import { useEffect, useMemo, useRef, useState } from 'react';
import { CaretRightIcon } from '@phosphor-icons/react';
import AgentBadge from './AgentBadge';
import { formatTime } from '@/utils/format';

const LEVEL_DOT = {
  info: 'bg-stone-300 dark:bg-stone-600',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  error: 'bg-red-500',
};

const AGENTS = ['planner', 'execution', 'validation', 'recovery', 'monitoring'];

function hasDetails(metadata) {
  return metadata && Object.keys(metadata).length > 0;
}

function EventRow({ event, nodeLabel }) {
  const [open, setOpen] = useState(false);
  const details = hasDetails(event.metadata);
  return (
    <li className="group">
      <div className="flex items-start gap-2.5 py-1.5">
        <span className="w-16 shrink-0 pt-0.5 font-mono text-[11px] tabular-nums text-stone-400">{formatTime(event.timestamp)}</span>
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${LEVEL_DOT[event.level] || LEVEL_DOT.info}`} aria-label={event.level} />
        <AgentBadge agent={event.agent} />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            disabled={!details}
            onClick={() => setOpen((o) => !o)}
            className="flex w-full items-start gap-1 text-left text-sm enabled:cursor-pointer"
            aria-expanded={details ? open : undefined}
          >
            {details && <CaretRightIcon className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400 transition-transform ${open ? 'rotate-90' : ''}`} />}
            <span className={event.level === 'error' ? 'text-red-700 dark:text-red-300' : ''}>{event.message}</span>
          </button>
          {nodeLabel && <p className="text-[11px] text-stone-400">{nodeLabel}</p>}
          {open && (
            <pre className="mt-1.5 max-h-60 overflow-auto rounded-lg bg-stone-50 p-2 text-[11px] leading-relaxed text-stone-600 dark:bg-stone-800/60 dark:text-stone-300">
              {JSON.stringify(event.metadata, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Per-agent event timeline with color-coded badges and an agent filter.
 * `nodes` (optional) maps node ids to labels.
 */
export default function ExecutionTimeline({ events, nodes = [], live = false, className = '' }) {
  const [filter, setFilter] = useState('all');
  const endRef = useRef(null);
  const labels = useMemo(() => Object.fromEntries(nodes.map((n) => [n.id, n.data?.label])), [nodes]);
  const shown = filter === 'all' ? events : events.filter((e) => e.agent === filter);

  useEffect(() => {
    if (live) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [events.length, live]);

  return (
    <div className={className}>
      <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label="Filter by agent">
        {['all', ...AGENTS].map((a) => {
          const count = a === 'all' ? events.length : events.filter((e) => e.agent === a).length;
          return (
            <button
              key={a}
              type="button"
              onClick={() => setFilter(a)}
              aria-pressed={filter === a}
              className={`rounded-full px-2.5 py-0.5 text-xs capitalize ${
                filter === a ? 'bg-stone-900 text-white dark:bg-white dark:text-stone-900' : 'bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300'
              }`}
            >
              {a} <span className="opacity-60">{count}</span>
            </button>
          );
        })}
      </div>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-stone-500">{events.length ? 'No events from this agent.' : 'Waiting for the first event…'}</p>
      ) : (
        <ol className="divide-y divide-stone-100 dark:divide-stone-800" aria-live={live ? 'polite' : undefined}>
          {shown.map((e) => (
            <EventRow key={e.id || `${e.seq}`} event={e} nodeLabel={e.nodeId ? labels[e.nodeId] || e.nodeId : null} />
          ))}
        </ol>
      )}
      <div ref={endRef} />
    </div>
  );
}
