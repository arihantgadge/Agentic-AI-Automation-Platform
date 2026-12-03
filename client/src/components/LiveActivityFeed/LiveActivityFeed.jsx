import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BroadcastIcon } from '@phosphor-icons/react';
import AgentBadge from '@/components/ExecutionTimeline/AgentBadge';
import { useSocket } from '@/hooks/useSocket';
import { AGENT_EVENTS } from '@/services/socket';
import { formatTime } from '@/utils/format';

const MAX = 25;
const LEVEL_TEXT = { error: 'text-red-700 dark:text-red-300', warning: 'text-amber-700 dark:text-amber-300', success: 'text-emerald-700 dark:text-emerald-300' };

/** Live stream of agent events across all of the user's runs (user room). */
export default function LiveActivityFeed() {
  const { socket, connected } = useSocket();
  const [events, setEvents] = useState([]);

  useEffect(() => {
    if (!socket) return undefined;
    const onEvent = (e) => setEvents((prev) => (prev.some((x) => x.id === e.id) ? prev : [e, ...prev].slice(0, MAX)));
    AGENT_EVENTS.forEach((ev) => socket.on(ev, onEvent));
    return () => AGENT_EVENTS.forEach((ev) => socket.off(ev, onEvent));
  }, [socket]);

  return (
    <div>
      <p className={`flex items-center gap-1.5 text-xs ${connected ? 'text-emerald-600' : 'text-stone-400'}`}>
        <BroadcastIcon className={`h-3.5 w-3.5 ${connected ? 'animate-pulse' : ''}`} />
        {connected ? 'Listening for agent activity' : 'Reconnecting…'}
      </p>
      {events.length === 0 ? (
        <p className="py-6 text-center text-sm text-stone-500">Run a workflow and each agent step will stream in here.</p>
      ) : (
        <ol className="mt-2 divide-y divide-stone-100 dark:divide-stone-800" aria-live="polite">
          {events.map((e) => (
            <li key={e.id} className="flex items-center gap-2.5 py-2">
              <span className="w-16 shrink-0 font-mono text-[11px] tabular-nums text-stone-400">{formatTime(e.timestamp)}</span>
              <AgentBadge agent={e.agent} />
              <span className={`min-w-0 flex-1 truncate text-sm ${LEVEL_TEXT[e.level] || ''}`} title={e.message}>
                {e.message}
              </span>
              <Link href={`/executions/${e.executionId}`} className="shrink-0 text-xs text-brand-700 hover:underline">
                View run
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
