import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { CircleNotchIcon, WarningIcon } from '@phosphor-icons/react';
import AppShell from '@/components/AppShell/AppShell';
import ProtectedRoute from '@/components/ProtectedRoute/ProtectedRoute';
import WorkflowCanvas, { FIT_VIEW } from '@/components/WorkflowCanvas/WorkflowCanvas';
import WorkflowToolbar from '@/components/WorkflowToolbar/WorkflowToolbar';
import NodePalette from '@/components/NodePalette/NodePalette';
import NodeConfigPanel from '@/components/NodeConfigPanel/NodeConfigPanel';
import WorkflowSettingsPanel from '@/components/NodeConfigPanel/WorkflowSettingsPanel';
import ExecutionPanel from '@/components/ExecutionPanel/ExecutionPanel';
import { executionApi } from '@/services/executionApi';
import Button from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/Modal';
import { workflowApi } from '@/services/workflowApi';
import { getErrorMessage } from '@/services/api';
import { useCatalogStore } from '@/store/catalogStore';
import { useWorkflowStore } from '@/store/workflowStore';
import { toast, useUiStore } from '@/store/uiStore';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

function Editor() {
  const router = useRouter();
  const { id } = router.query;
  const { fitView } = useReactFlow();
  const { workflow, dirty, selectedNodeId, loadWorkflow, markSaved, toPayload, reset } = useWorkflowStore();
  const loadCatalog = useCatalogStore((s) => s.loadCatalog);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showPalette, setShowPalette] = useState(false); // small-screen drawer
  const paletteHidden = useUiStore((s) => s.paletteHidden);
  const togglePaletteHidden = useUiStore((s) => s.togglePaletteHidden);
  const [showPanel, setShowPanel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [runId, setRunId] = useState(null);
  const [starting, setStarting] = useState(false);

  useUnsavedChangesGuard(dirty);

  useEffect(() => {
    if (!id) return undefined;
    let cancelled = false;
    setLoadError(null);
    reset();
    setRunId(null);
    Promise.all([loadCatalog(), workflowApi.get(id)])
      .then(([, wf]) => !cancelled && loadWorkflow(wf))
      .catch((err) => !cancelled && setLoadError(err));
    return () => {
      cancelled = true;
    };
  }, [id, loadCatalog, loadWorkflow, reset]);

  // Open the config panel on small screens when a node gets selected.
  useEffect(() => {
    if (selectedNodeId) setShowPanel(true);
  }, [selectedNodeId]);

  /** Saves the workflow; resolves true on success. */
  const save = useCallback(async () => {
    if (saving || !useWorkflowStore.getState().workflow) return false;
    setSaving(true);
    try {
      const saved = await workflowApi.update(id, toPayload());
      markSaved(saved);
      const warnings = saved.validation?.warnings?.length || 0;
      toast.success(`Saved v${saved.version}${warnings ? ` · ${warnings} check${warnings > 1 ? 's' : ''} to fix before running` : ''}`);
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err, 'Save failed'));
      return false;
    } finally {
      setSaving(false);
    }
  }, [id, saving, toPayload, markSaved]);

  /** Saves unsaved edits first, then queues a run and opens the run panel. */
  const run = async () => {
    if (starting) return;
    setStarting(true);
    try {
      if (useWorkflowStore.getState().dirty && !(await save())) return;
      const execution = await executionApi.run(id);
      setRunId(execution.id);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not start the run'));
    } finally {
      setStarting(false);
    }
  };

  // Ctrl/Cmd + S
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (useWorkflowStore.getState().dirty) save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  /** Re-centers the workflow after a panel toggles. React Flow measures the resized canvas at the end of the next frame, so fit in the one after. */
  const refitCanvas = () => requestAnimationFrame(() => requestAnimationFrame(() => fitView({ ...FIT_VIEW, duration: 300 })));

  /** The palette is a drawer on small screens and a docked column from Tailwind's lg up. */
  const togglePalette = () => {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      togglePaletteHidden();
      refitCanvas();
    } else setShowPalette((s) => !s);
  };

  const duplicate = async () => {
    if (dirty) {
      toast.info('Save your changes before duplicating');
      return;
    }
    try {
      const copy = await workflowApi.duplicate(id);
      toast.success(`Created "${copy.name}"`);
      router.push(`/workflows/${copy.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await workflowApi.remove(id);
      useWorkflowStore.setState({ dirty: false });
      toast.success('Workflow deleted');
      router.replace('/workflows');
    } catch (err) {
      toast.error(getErrorMessage(err));
      setDeleting(false);
    }
  };

  if (loadError) {
    const notFound = loadError.response?.status === 404 || loadError.response?.status === 400;
    return (
      <AppShell title="Workflow">
        <div className="mx-auto max-w-md py-16 text-center">
          <WarningIcon className="mx-auto h-8 w-8 text-amber-500" />
          <h2 className="mt-3 font-semibold">{notFound ? 'Workflow not found' : 'Could not load workflow'}</h2>
          <p className="mt-1 text-sm text-stone-500">{getErrorMessage(loadError)}</p>
          <Button className="mt-5" variant="secondary" onClick={() => router.push('/workflows')}>
            Back to workflows
          </Button>
        </div>
      </AppShell>
    );
  }

  if (!workflow) {
    return (
      <AppShell title="Workflow" fullBleed>
        <div className="flex h-full items-center justify-center">
          <CircleNotchIcon className="h-6 w-6 animate-spin text-brand-700" aria-label="Loading workflow" />
        </div>
      </AppShell>
    );
  }

  const sidePanelBase =
    'absolute inset-y-0 z-20 shrink-0 border-stone-200 bg-white shadow-xl transition-transform dark:border-stone-800 dark:bg-stone-900 lg:static lg:z-auto lg:translate-x-0 lg:shadow-none';

  return (
    <AppShell title={workflow.name || 'Workflow'} fullBleed>
      <div className="flex h-full flex-col">
        <WorkflowToolbar
          name={workflow.name}
          status={workflow.status}
          version={workflow.version}
          dirty={dirty}
          saving={saving}
          onSave={save}
          onDuplicate={duplicate}
          onDelete={() => setConfirmDelete(true)}
          onRun={run}
          runDisabledReason={starting ? 'Starting…' : undefined}
          onTogglePalette={togglePalette}
          onTogglePanel={() => setShowPanel((s) => !s)}
        />

        <div className="relative flex min-h-0 flex-1">
          <aside className={`${sidePanelBase} left-0 w-72 border-r ${showPalette ? 'translate-x-0' : '-translate-x-full'} ${paletteHidden ? 'lg:hidden' : ''}`} aria-label="Node palette">
            <NodePalette onAdded={() => setShowPalette(false)} />
          </aside>

          <div className="min-w-0 flex-1 bg-stone-50 dark:bg-stone-950">
            <WorkflowCanvas />
          </div>

          <aside className={`${sidePanelBase} right-0 w-80 border-l ${showPanel ? 'translate-x-0' : 'translate-x-full'}`} aria-label="Configuration">
            {selectedNodeId ? <NodeConfigPanel nodeId={selectedNodeId} /> : <WorkflowSettingsPanel />}
          </aside>
        </div>

        {runId && (
          <ExecutionPanel
            key={runId}
            executionId={runId}
            onClose={() => setRunId(null)}
            onRetried={(execution) => setRunId(execution.id)}
            onToggle={refitCanvas}
          />
        )}
      </div>

      <ConfirmModal
        open={confirmDelete}
        title="Delete workflow?"
        message={`"${workflow.name}" will be permanently deleted. This cannot be undone.`}
        confirmLabel="Delete"
        danger
        loading={deleting}
        onConfirm={remove}
        onClose={() => setConfirmDelete(false)}
      />
    </AppShell>
  );
}

export default function WorkflowEditorPage() {
  return (
    <ProtectedRoute>
      <ReactFlowProvider>
        <Editor />
      </ReactFlowProvider>
    </ProtectedRoute>
  );
}
