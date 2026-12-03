import { useCallback, useEffect, useRef, useState } from 'react';
import { executionApi, isTerminal } from '@/services/executionApi';
import { getErrorMessage } from '@/services/api';
import { AGENT_EVENTS } from '@/services/socket';
import { useSocket } from './useSocket';

const FALLBACK_POLL_MS = 2000;

function mergeEvents(list, incoming) {
  const byId = new Map(list.map((e) => [e.id, e]));
  incoming.forEach((e) => byId.set(e.id, e));
  return [...byId.values()].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

/**
 * Follows one execution live: subscribes to its Socket.IO room for agent events and status
 * changes, and falls back to polling while the socket is disconnected.
 */
export function useExecutionStream(executionId) {
  const { socket, connected } = useSocket();
  const [execution, setExecution] = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const statusTimer = useRef(null);

  const fetchAll = useCallback(async () => {
    if (!executionId) return null;
    try {
      const [exec, tl] = await Promise.all([executionApi.get(executionId), executionApi.timeline(executionId)]);
      if (!alive.current) return null;
      setExecution(exec);
      setEvents((prev) => mergeEvents(prev, tl.events));
      setError('');
      return exec;
    } catch (err) {
      if (alive.current) setError(getErrorMessage(err));
      return null;
    }
  }, [executionId]);

  const refreshExecution = useCallback(async () => {
    try {
      const exec = await executionApi.get(executionId);
      if (alive.current) setExecution(exec);
      return exec;
    } catch {
      return null;
    }
  }, [executionId]);

  // Initial load / id change
  useEffect(() => {
    alive.current = true;
    setExecution(null);
    setEvents([]);
    setError('');
    if (executionId) fetchAll();
    return () => {
      alive.current = false;
      clearTimeout(statusTimer.current);
    };
  }, [executionId, fetchAll]);

  // Live: join the execution room and listen
  useEffect(() => {
    if (!socket || !connected || !executionId) return undefined;
    socket.emit('execution:subscribe', executionId, () => {});
    fetchAll(); // fill anything missed before (re)connecting

    const onAgent = (e) => {
      if (e.executionId === executionId) setEvents((prev) => mergeEvents(prev, [e]));
    };
    const onStatus = (s) => {
      if (s.executionId !== executionId) return;
      setExecution((prev) => (prev ? { ...prev, status: s.status, currentNodeId: s.currentNodeId, retryCount: s.retryCount, error: s.error ?? prev.error } : prev));
      // Fetch node states/output, coalescing bursts of status events.
      clearTimeout(statusTimer.current);
      statusTimer.current = setTimeout(refreshExecution, 150);
    };
    AGENT_EVENTS.forEach((ev) => socket.on(ev, onAgent));
    socket.on('execution:status', onStatus);
    return () => {
      AGENT_EVENTS.forEach((ev) => socket.off(ev, onAgent));
      socket.off('execution:status', onStatus);
      socket.emit('execution:unsubscribe', executionId);
    };
  }, [socket, connected, executionId, fetchAll, refreshExecution]);

  // Fallback polling while disconnected
  useEffect(() => {
    if (connected || !executionId || !execution || isTerminal(execution.status)) return undefined;
    const t = setInterval(fetchAll, FALLBACK_POLL_MS);
    return () => clearInterval(t);
  }, [connected, executionId, execution, fetchAll]);

  /** Fetch now (call after pause/resume/cancel). */
  const refresh = useCallback(() => fetchAll(), [fetchAll]);

  return { execution, events, error, refresh, live: connected };
}
