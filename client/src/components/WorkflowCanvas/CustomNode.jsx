import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import { WarningCircleIcon } from '@phosphor-icons/react';
import { useWorkflowStore } from '@/store/workflowStore';
import { CATEGORY_STYLES, nodeIcon } from '@/utils/nodeIcons';
import { missingFields } from '@/utils/graph';

/** Ring colors for the per-node execution state (used from Phase 4). */
const RUN_RING = {
  pending: 'ring-2 ring-stone-300',
  running: 'ring-2 ring-blue-500 animate-pulse',
  success: 'ring-2 ring-emerald-500',
  failed: 'ring-2 ring-red-500',
  skipped: 'opacity-50',
};

const handleClass = '!h-3 !w-3 !border-2 !border-white !bg-stone-400 dark:!border-stone-900';

function CustomNode({ data, selected }) {
  const def = useWorkflowStore((s) => s.catalogByType[data.nodeType]);
  const style = CATEGORY_STYLES[data.category] || CATEGORY_STYLES.action;
  const Icon = nodeIcon(def?.icon);
  const missing = missingFields(def, data.config);
  const isTrigger = data.category === 'trigger';
  const branches = def?.handles;

  return (
    <div
      className={`w-60 rounded-xl border border-l-4 bg-white shadow-sm transition-shadow dark:bg-stone-900 ${style.accent} ${
        selected ? 'border-brand-500 shadow-md ring-2 ring-brand-500/30' : 'border-stone-200 dark:border-stone-700'
      } ${data.runStatus ? RUN_RING[data.runStatus] || '' : ''}`}
    >
      {!isTrigger && <Handle type="target" position={Position.Left} className={handleClass} />}

      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${style.icon}`}>
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">{data.label}</p>
          <p className="truncate text-[11px] text-stone-500">
            {style.label} · {def?.label || data.nodeType}
          </p>
        </div>
        {missing.length > 0 && (
          <span title={`Missing: ${missing.join(', ')}`} aria-label={`Missing fields: ${missing.join(', ')}`}>
            <WarningCircleIcon className="h-4 w-4 text-amber-500" />
          </span>
        )}
      </div>

      {branches ? (
        branches.map((h, i) => (
          <div key={h}>
            <Handle
              id={h}
              type="source"
              position={Position.Right}
              style={{ top: `${((i + 1) / (branches.length + 1)) * 100}%` }}
              className={`${handleClass} ${h === 'true' ? '!bg-emerald-500' : '!bg-red-400'}`}
            />
            <span
              className="pointer-events-none absolute right-2.5 -translate-y-1/2 text-[10px] font-medium uppercase text-stone-400"
              style={{ top: `${((i + 1) / (branches.length + 1)) * 100}%` }}
            >
              {h}
            </span>
          </div>
        ))
      ) : (
        <Handle type="source" position={Position.Right} className={handleClass} />
      )}
    </div>
  );
}

export default memo(CustomNode);
