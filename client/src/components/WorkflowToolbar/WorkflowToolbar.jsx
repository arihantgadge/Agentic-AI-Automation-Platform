import Link from 'next/link';
import { ArrowLeftIcon, CopyIcon, FloppyDiskIcon, PlayIcon, SidebarSimpleIcon, SlidersHorizontalIcon, TrashIcon } from '@phosphor-icons/react';
import Button from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';

/**
 * Top bar for the workflow editor and builder.
 * Actions are optional; any handler left undefined hides its button.
 */
export default function WorkflowToolbar({
  name,
  status,
  version,
  dirty,
  saving,
  onSave,
  onDuplicate,
  onDelete,
  onRun,
  runDisabledReason,
  onTogglePalette,
  onTogglePanel,
  backHref = '/workflows',
}) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-stone-200 bg-white px-3 dark:border-stone-800 dark:bg-stone-900 sm:px-4">
      <Link href={backHref} className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800" aria-label="Back to workflows">
        <ArrowLeftIcon className="h-4 w-4" />
      </Link>
      {onTogglePalette && (
        <button onClick={onTogglePalette} className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800" title="Show or hide the node list" aria-label="Show or hide the node list">
          <SidebarSimpleIcon className="h-4 w-4" />
        </button>
      )}

      <div className="flex min-w-0 items-center gap-2">
        <h2 className="truncate text-sm font-semibold">{name || 'Untitled workflow'}</h2>
        {status && <StatusBadge status={status} />}
        {version !== undefined && <span className="hidden text-xs text-stone-400 sm:inline">v{version}</span>}
        {dirty && (
          <span className="hidden items-center gap-1 text-xs text-amber-600 sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Unsaved
          </span>
        )}
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        {onDelete && (
          <Button variant="ghost" size="sm" onClick={onDelete} aria-label="Delete workflow" title="Delete">
            <TrashIcon className="h-4 w-4" />
          </Button>
        )}
        {onDuplicate && (
          <Button variant="ghost" size="sm" onClick={onDuplicate} aria-label="Duplicate workflow" title="Duplicate">
            <CopyIcon className="h-4 w-4" />
          </Button>
        )}
        {onRun && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onRun}
            disabled={Boolean(runDisabledReason)}
            title={runDisabledReason || (dirty ? 'Save and run' : 'Run workflow')}
          >
            <PlayIcon className="h-4 w-4" /> <span className="hidden sm:inline">Run</span>
          </Button>
        )}
        {onSave && (
          <Button size="sm" onClick={onSave} loading={saving} disabled={!dirty && !saving} title="Save (Ctrl+S)">
            {!saving && <FloppyDiskIcon className="h-4 w-4" />} Save
          </Button>
        )}
        {onTogglePanel && (
          <button onClick={onTogglePanel} className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100 lg:hidden dark:hover:bg-stone-800" aria-label="Toggle settings panel">
            <SlidersHorizontalIcon className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
