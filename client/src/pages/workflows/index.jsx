import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { CaretLeftIcon, CaretRightIcon, CopyIcon, DotsThreeIcon, FlowArrowIcon, MagnifyingGlassIcon, PlusIcon, SparkleIcon, TrashIcon } from '@phosphor-icons/react';
import AppShell from '@/components/AppShell/AppShell';
import ProtectedRoute from '@/components/ProtectedRoute/ProtectedRoute';
import CreateWorkflowModal from '@/components/CreateWorkflowModal/CreateWorkflowModal';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { ConfirmModal } from '@/components/ui/Modal';
import { StatusBadge, Tag } from '@/components/ui/Badge';
import { workflowApi } from '@/services/workflowApi';
import { getErrorMessage } from '@/services/api';
import { useWorkflowStore } from '@/store/workflowStore';
import { toast } from '@/store/uiStore';
import { CATEGORY_STYLES, nodeIcon } from '@/utils/nodeIcons';
import { timeAgo } from '@/utils/format';

const SORTS = [
  { value: '-updatedAt', label: 'Recently updated' },
  { value: '-createdAt', label: 'Newest' },
  { value: 'name', label: 'Name A–Z' },
  { value: '-name', label: 'Name Z–A' },
];

const selectCls =
  'h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-stone-700 dark:bg-stone-900';

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function RowMenu({ onDuplicate, onDelete }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" onMouseLeave={() => setOpen(false)}>
      <button
        onClick={(e) => {
          e.preventDefault();
          setOpen((o) => !o);
        }}
        className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600 dark:hover:bg-stone-800"
        aria-label="Workflow actions"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <DotsThreeIcon className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-10 w-40 rounded-lg border border-stone-200 bg-white p-1 shadow-lg dark:border-stone-700 dark:bg-stone-900">
          <button role="menuitem" onClick={(e) => { e.preventDefault(); setOpen(false); onDuplicate(); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-stone-100 dark:hover:bg-stone-800">
            <CopyIcon className="h-4 w-4" /> Duplicate
          </button>
          <button role="menuitem" onClick={(e) => { e.preventDefault(); setOpen(false); onDelete(); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10">
            <TrashIcon className="h-4 w-4" /> Delete
          </button>
        </div>
      )}
    </div>
  );
}

function WorkflowCard({ wf, catalogByType, onDuplicate, onDelete }) {
  return (
    <Link
      href={`/workflows/${wf.id}`}
      className="group flex flex-col rounded-2xl border border-peach bg-white p-5 transition hover:border-brand-300 hover:shadow-sm dark:border-stone-800 dark:bg-stone-900 dark:hover:border-brand-500/50"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold group-hover:text-brand-800 dark:group-hover:text-brand-100">{wf.name}</h3>
          <p className="mt-0.5 text-xs text-stone-500">
            v{wf.version} · updated {timeAgo(wf.updatedAt)}
          </p>
        </div>
        <StatusBadge status={wf.status} />
        <RowMenu onDuplicate={() => onDuplicate(wf)} onDelete={() => onDelete(wf)} />
      </div>
      <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-sm text-stone-600 dark:text-stone-400">
        {wf.description || <span className="text-stone-400">No description</span>}
      </p>
      <div className="mt-4 flex items-center gap-1">
        {wf.nodeTypes.slice(0, 6).map((type) => {
          const def = catalogByType[type];
          const Icon = nodeIcon(def?.icon);
          return (
            <span key={type} title={def?.label || type} className={`flex h-7 w-7 items-center justify-center rounded-md ${CATEGORY_STYLES[def?.category]?.icon || 'bg-stone-100'}`}>
              <Icon className="h-3.5 w-3.5" />
            </span>
          );
        })}
        <span className="ml-1 text-xs text-stone-500">{wf.nodeCount} nodes</span>
      </div>
      {wf.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {wf.tags.slice(0, 4).map((t) => <Tag key={t}>{t}</Tag>)}
        </div>
      )}
    </Link>
  );
}

function WorkflowsList() {
  const router = useRouter();
  const { catalogByType, loadCatalog } = useWorkflowStore();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('-updatedAt');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const debouncedSearch = useDebounced(search);

  useEffect(() => {
    loadCatalog().catch(() => {});
  }, [loadCatalog]);

  useEffect(() => {
    if (router.query.new === '1') setCreateOpen(true);
  }, [router.query.new]);

  const fetchList = useCallback(async () => {
    setError('');
    try {
      const res = await workflowApi.list({
        search: debouncedSearch || undefined,
        status: status || undefined,
        tag: tag || undefined,
        sort,
        page,
        limit: 12,
      });
      setData(res);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, [debouncedSearch, status, tag, sort, page]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  useEffect(() => setPage(1), [debouncedSearch, status, tag, sort]);

  const duplicate = async (wf) => {
    try {
      const copy = await workflowApi.duplicate(wf.id);
      toast.success(`Created "${copy.name}"`);
      fetchList();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await workflowApi.remove(toDelete.id);
      toast.success(`Deleted "${toDelete.name}"`);
      setToDelete(null);
      fetchList();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const filtersActive = Boolean(debouncedSearch || status || tag);
  const meta = data?.meta;

  return (
    <AppShell title="Workflows">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search workflows</span>
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, description or tag"
            className="h-9 w-full rounded-lg border border-stone-200 bg-white pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-stone-700 dark:bg-stone-900"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
            <option value="">All statuses</option>
            {['draft', 'active', 'paused', 'archived'].map((s) => (
              <option key={s} value={s} className="capitalize">{s[0].toUpperCase() + s.slice(1)}</option>
            ))}
          </select>
          <select aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} className={selectCls}>
            <option value="">All tags</option>
            {(meta?.tags || []).map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} className={selectCls}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          <Link
            href="/workflows/builder"
            className="inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-medium text-stone-700 ring-1 ring-inset ring-stone-200 hover:bg-stone-50 dark:text-stone-200 dark:ring-stone-700 dark:hover:bg-stone-800"
          >
            <SparkleIcon className="h-4 w-4 text-brand-700" /> Generate with AI
          </Link>
          <Button size="md" className="!h-9" onClick={() => setCreateOpen(true)}>
            <PlusIcon className="h-4 w-4" /> New workflow
          </Button>
        </div>
      </div>

      <div className="mt-6">
        {error ? (
          <EmptyState icon={FlowArrowIcon} title="Could not load workflows" message={error} action={<Button variant="secondary" onClick={fetchList}>Try again</Button>} />
        ) : !data ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-48 rounded-2xl" />)}
          </div>
        ) : data.items.length === 0 ? (
          filtersActive ? (
            <EmptyState icon={MagnifyingGlassIcon} title="No matching workflows" message="Try a different search or clear the filters." action={<Button variant="secondary" onClick={() => { setSearch(''); setStatus(''); setTag(''); }}>Clear filters</Button>} />
          ) : (
            <EmptyState
              icon={FlowArrowIcon}
              title="No workflows yet"
              message="Describe an automation and let AI build it, or start from a blank canvas."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link href="/workflows/builder" className="inline-flex h-10 items-center gap-2 rounded-lg bg-stone-900 px-4 text-sm font-semibold text-white shadow-sm transition duration-300 ease-out hover:bg-stone-800 active:scale-[0.98] dark:bg-white dark:text-stone-900">
                    <SparkleIcon className="h-4 w-4" /> Generate with AI
                  </Link>
                  <Button variant="secondary" onClick={() => setCreateOpen(true)}><PlusIcon className="h-4 w-4" /> Blank workflow</Button>
                </div>
              }
            />
          )
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {data.items.map((wf) => (
                <WorkflowCard key={wf.id} wf={wf} catalogByType={catalogByType} onDuplicate={duplicate} onDelete={setToDelete} />
              ))}
            </div>
            {meta.totalPages > 1 && (
              <div className="mt-6 flex items-center justify-between text-sm text-stone-500">
                <span>
                  {meta.total} workflows · page {meta.page} of {meta.totalPages}
                </span>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    <CaretLeftIcon className="h-4 w-4" /> Prev
                  </Button>
                  <Button variant="secondary" size="sm" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)}>
                    Next <CaretRightIcon className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <CreateWorkflowModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <ConfirmModal
        open={Boolean(toDelete)}
        title="Delete workflow?"
        message={`"${toDelete?.name}" will be permanently deleted. This cannot be undone.`}
        confirmLabel="Delete"
        danger
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </AppShell>
  );
}

export default function WorkflowsPage() {
  return (
    <ProtectedRoute>
      <WorkflowsList />
    </ProtectedRoute>
  );
}
