import { useState } from 'react';
import { CheckCircleIcon, WarningCircleIcon, WarningIcon, XIcon } from '@phosphor-icons/react';
import { useCatalogStore } from '@/store/catalogStore';
import { useWorkflowStore } from '@/store/workflowStore';
import { graphIssues } from '@/utils/graph';

const STATUSES = ['draft', 'active', 'paused', 'archived'];
const inputCls =
  'block w-full rounded-lg border border-stone-200 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-stone-700 dark:bg-stone-900';

/** Shown in the right panel when no node is selected. */
export default function WorkflowSettingsPanel() {
  const { workflow, nodes, edges, updateMeta, selectNode } = useWorkflowStore();
  const catalogByType = useCatalogStore((s) => s.catalogByType);
  const [tagDraft, setTagDraft] = useState('');
  if (!workflow) return null;

  const issues = graphIssues(nodes, edges, catalogByType);

  const addTag = () => {
    const t = tagDraft.trim().toLowerCase();
    if (t && !workflow.tags.includes(t) && workflow.tags.length < 20) updateMeta({ tags: [...workflow.tags, t] });
    setTagDraft('');
  };

  // Selecting the node on the canvas opens its config panel.
  const focusNode = (id) => selectNode(id);

  return (
    <div className="h-full space-y-5 overflow-y-auto p-4">
      <div>
        <h3 className="text-sm font-semibold">Workflow settings</h3>
        <p className="text-xs text-stone-500">Select a node to configure it.</p>
      </div>

      <div>
        <label htmlFor="wf-name" className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">Name</label>
        <input id="wf-name" value={workflow.name} maxLength={120} onChange={(e) => updateMeta({ name: e.target.value })} className={`${inputCls} h-9`} />
      </div>

      <div>
        <label htmlFor="wf-desc" className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">Description</label>
        <textarea id="wf-desc" rows={3} maxLength={2000} value={workflow.description} onChange={(e) => updateMeta({ description: e.target.value })} className={`${inputCls} py-2`} />
      </div>

      <div>
        <label htmlFor="wf-status" className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">Status</label>
        <select id="wf-status" value={workflow.status} onChange={(e) => updateMeta({ status: e.target.value })} className={`${inputCls} h-9 capitalize`}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <p className="mt-1 text-[11px] text-stone-500">Active workflows must pass every check below.</p>
      </div>

      <div>
        <label htmlFor="wf-tag" className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">Tags</label>
        <div className="flex flex-wrap gap-1">
          {workflow.tags.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-1.5 py-0.5 text-xs dark:bg-stone-800">
              {t}
              <button onClick={() => updateMeta({ tags: workflow.tags.filter((x) => x !== t) })} aria-label={`Remove tag ${t}`}>
                <XIcon className="h-3 w-3 text-stone-400 hover:text-stone-600" />
              </button>
            </span>
          ))}
        </div>
        <input
          id="wf-tag"
          value={tagDraft}
          maxLength={30}
          onChange={(e) => setTagDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addTag();
            }
          }}
          onBlur={addTag}
          placeholder="Add a tag and press Enter"
          className={`${inputCls} mt-2 h-9`}
        />
      </div>

      <div className="border-t border-stone-200 pt-4 dark:border-stone-800">
        <h4 className="text-xs font-semibold text-stone-700 dark:text-stone-300">Checks</h4>
        {issues.length === 0 ? (
          <p className="mt-2 flex items-center gap-2 text-xs text-emerald-600">
            <CheckCircleIcon className="h-4 w-4" /> Ready to run
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {issues.map((issue, i) => (
              <li key={i}>
                <button
                  type="button"
                  disabled={!issue.nodeId}
                  onClick={() => issue.nodeId && focusNode(issue.nodeId)}
                  className="flex w-full items-start gap-2 rounded-md text-left text-xs text-stone-600 enabled:hover:text-stone-900 dark:text-stone-400 dark:enabled:hover:text-stone-200"
                >
                  {issue.level === 'error' ? (
                    <WarningCircleIcon className="mt-px h-3.5 w-3.5 shrink-0 text-red-500" />
                  ) : (
                    <WarningIcon className="mt-px h-3.5 w-3.5 shrink-0 text-amber-500" />
                  )}
                  {issue.message}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-2 border-t border-stone-200 pt-4 text-xs dark:border-stone-800">
        <dt className="text-stone-500">Version</dt>
        <dd className="text-right font-medium">v{workflow.version}</dd>
        <dt className="text-stone-500">Nodes / edges</dt>
        <dd className="text-right font-medium">{nodes.length} / {edges.length}</dd>
        <dt className="text-stone-500">Created by</dt>
        <dd className="text-right font-medium">{workflow.generatedBy}</dd>
      </dl>
    </div>
  );
}
