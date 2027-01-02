import { useState } from 'react';
import { CheckIcon, CopyIcon, TrashIcon } from '@phosphor-icons/react';
import FieldRenderer from './FieldRenderer';
import { useCatalogStore } from '@/store/catalogStore';
import { useWorkflowStore } from '@/store/workflowStore';
import { CATEGORY_STYLES, nodeIcon } from '@/utils/nodeIcons';
import { missingFields, upstreamNodes } from '@/utils/graph';

function VariableChip({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] text-stone-600 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300"
      title="Copy"
    >
      {text}
      {copied ? <CheckIcon className="h-3 w-3 text-emerald-600" /> : <CopyIcon className="h-3 w-3 opacity-50" />}
    </button>
  );
}

/** Right-hand panel for the selected node. */
export default function NodeConfigPanel({ nodeId }) {
  const { nodes, edges, updateNodeConfig, updateNodeData, deleteNode } = useWorkflowStore();
  const catalogByType = useCatalogStore((s) => s.catalogByType);
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return null;

  const def = catalogByType[node.data.nodeType];
  const style = CATEGORY_STYLES[node.data.category] || CATEGORY_STYLES.action;
  const Icon = nodeIcon(def?.icon);
  const missing = new Set(missingFields(def, node.data.config));
  const upstream = upstreamNodes(node.id, nodes, edges);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-stone-200 p-4 dark:border-stone-800">
        <div className="flex items-center gap-3">
          <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${style.icon}`}>
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-stone-400">{style.label}</p>
            <p className="truncate text-sm font-semibold">{def?.label || node.data.nodeType}</p>
          </div>
        </div>
        {def?.description && <p className="mt-2 text-xs text-stone-500">{def.description}</p>}
        <p className="mt-2 font-mono text-[11px] text-stone-400">id: {node.id}</p>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <div>
          <label htmlFor="node-label" className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
            Node name
          </label>
          <input
            id="node-label"
            value={node.data.label}
            maxLength={120}
            onChange={(e) => updateNodeData(node.id, { label: e.target.value })}
            className="block h-9 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-stone-700 dark:bg-stone-900"
          />
        </div>

        {def?.configSchema.map((field) => (
          <FieldRenderer
            key={field.name}
            field={field}
            value={node.data.config?.[field.name]}
            missing={missing.has(field.name)}
            onChange={(value) => updateNodeConfig(node.id, field.name, value)}
          />
        ))}

        {def?.provider && (
          <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500 dark:bg-stone-800/60">
            Uses your <span className="font-medium">{def.provider}</span> connection. Connect it on the Integrations page
            before running.
          </p>
        )}

        <div className="border-t border-stone-200 pt-4 dark:border-stone-800">
          <h4 className="text-xs font-semibold text-stone-700 dark:text-stone-300">Available variables</h4>
          {upstream.length === 0 ? (
            <p className="mt-1 text-xs text-stone-500">Connect an earlier node to use its output here.</p>
          ) : (
            <div className="mt-2 space-y-2">
              {upstream.map((u) => (
                <div key={u.id}>
                  <p className="text-[11px] text-stone-500">{u.data.label}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(catalogByType[u.data.nodeType]?.outputs || []).map((o) => (
                      <VariableChip key={o} text={`{{${u.id}.output.${o}}}`} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-stone-200 p-4 dark:border-stone-800">
        <button
          type="button"
          onClick={() => deleteNode(node.id)}
          className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
        >
          <TrashIcon className="h-4 w-4" /> Delete node
        </button>
      </div>
    </div>
  );
}
