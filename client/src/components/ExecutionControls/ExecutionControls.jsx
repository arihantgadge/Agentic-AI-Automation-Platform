import { useState } from 'react';
import { ArrowCounterClockwiseIcon, PauseIcon, PlayIcon, StopIcon } from '@phosphor-icons/react';
import Button from '@/components/ui/Button';
import { executionApi, isTerminal } from '@/services/executionApi';
import { getErrorMessage } from '@/services/api';
import { toast } from '@/store/uiStore';

/** Pause / Resume / Cancel / Retry for one execution. `onChange(execution)` after each action. */
export default function ExecutionControls({ execution, onChange, onRetried, size = 'sm' }) {
  const [busy, setBusy] = useState(null);
  if (!execution) return null;
  const { status } = execution;

  const act = async (name, fn, okMessage) => {
    setBusy(name);
    try {
      const result = await fn(execution.id);
      if (okMessage) toast.info(okMessage);
      if (name === 'retry') onRetried?.(result);
      else onChange?.(result);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {['PENDING', 'RUNNING', 'RETRYING'].includes(status) && (
        <Button variant="secondary" size={size} loading={busy === 'pause'} onClick={() => act('pause', executionApi.pause, 'Pausing before the next step')}>
          {busy !== 'pause' && <PauseIcon className="h-4 w-4" />} Pause
        </Button>
      )}
      {status === 'PAUSED' && (
        <Button variant="secondary" size={size} loading={busy === 'resume'} onClick={() => act('resume', executionApi.resume)}>
          {busy !== 'resume' && <PlayIcon className="h-4 w-4" />} Resume
        </Button>
      )}
      {!isTerminal(status) && (
        <Button variant="ghost" size={size} loading={busy === 'cancel'} onClick={() => act('cancel', executionApi.cancel, 'Execution cancelled')} className="text-red-600 hover:!bg-red-50 dark:hover:!bg-red-500/10">
          {busy !== 'cancel' && <StopIcon className="h-4 w-4" />} Cancel
        </Button>
      )}
      {isTerminal(status) && (
        <Button variant="secondary" size={size} loading={busy === 'retry'} onClick={() => act('retry', executionApi.retry, 'Retry queued')}>
          {busy !== 'retry' && <ArrowCounterClockwiseIcon className="h-4 w-4" />} Retry
        </Button>
      )}
    </div>
  );
}
