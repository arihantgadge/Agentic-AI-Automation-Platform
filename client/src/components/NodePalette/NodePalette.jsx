import { useMemo, useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import { MagnifyingGlassIcon } from '@phosphor-icons/react';
import { useCatalogStore } from '@/store/catalogStore';
import { useWorkflowStore } from '@/store/workflowStore';
import { CATEGORY_STYLES, nodeIcon } from '@/utils/nodeIcons';
import { DRAG_MIME } from '@/components/WorkflowCanvas/WorkflowCanvas';

/**
 * Node catalog grouped by category. Drag an item onto the canvas, or click it to add it
 * at the center of the current view. Must be rendered inside a <ReactFlowProvider>.
 */
export default function NodePalette({ onAdded }) {
  const { addNode, nodes } = useWorkflowStore();
  const { catalog, catalogByType } = useCatalogStore();
  const { screenToFlowPosition } = useReactFlow();
  const [query, setQuery] = useState('');

  const hasTrigger = nodes.some((n) => catalogByType[n.data.nodeType]?.category === 'trigger');

  const groups = useMemo(() => {
    if (!catalog) return [];
    const q = query.trim().toLowerCase();
    return catalog.categories
      .map((c) => ({
        ...c,
        items: catalog.nodes.filter(
          (n) =>
            n.category === c.key &&
            (!q || n.label.toLowerCase().includes(q) || n.description.toLowerCase().includes(q) || n.type.includes(q))
        ),
      }))
      .filter((g) => g.items.length);
  }, [catalog, query]);

  const addAtCenter = (type) => {
    const canvas = document.querySelector('.react-flow');
    const rect = canvas?.getBoundingClientRect();
    const center = rect
      ? screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, { snapToGrid: true })
      : { x: 0, y: 0 };
    // Nudge so repeated clicks don't stack exactly.
    const offset = (nodes.length % 5) * 20;
    addNode(type, { x: center.x - 120 + offset, y: center.y - 28 + offset });
    onAdded?.();
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-stone-200 p-3 dark:border-stone-800">
        <label className="relative block">
          <span className="sr-only">Search nodes</span>
          <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search nodes"
            className="h-9 w-full rounded-lg border border-stone-200 bg-white pl-8 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-stone-700 dark:bg-stone-900"
          />
        </label>
        <p className="mt-2 text-[11px] text-stone-500">Drag onto the canvas, or click to add.</p>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-3">
        {!catalog &&
          Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-11 animate-pulse rounded-lg bg-stone-100 dark:bg-stone-800" />)}

        {groups.map((group) => (
          <section key={group.key}>
            <h3 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">{group.label}</h3>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = nodeIcon(item.icon);
                const blocked = item.category === 'trigger' && hasTrigger;
                return (
                  <li key={item.type}>
                    <button
                      type="button"
                      draggable={!blocked}
                      disabled={blocked}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DRAG_MIME, item.type);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => addAtCenter(item.type)}
                      title={blocked ? 'A workflow can only have one trigger' : item.description}
                      className="flex w-full cursor-grab items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-stone-200 hover:bg-white active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40 dark:hover:border-stone-700 dark:hover:bg-stone-800"
                    >
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${CATEGORY_STYLES[item.category].icon}`}>
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{item.label}</span>
                        <span className="block truncate text-[11px] text-stone-500">{item.description}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {catalog && groups.length === 0 && <p className="px-1 text-sm text-stone-500">No nodes match &ldquo;{query}&rdquo;.</p>}
      </div>
    </div>
  );
}
