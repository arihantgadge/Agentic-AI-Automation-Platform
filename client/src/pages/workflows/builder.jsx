import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { SparkleIcon, XIcon } from '@phosphor-icons/react';
import AppShell from '@/components/AppShell/AppShell';
import ProtectedRoute from '@/components/ProtectedRoute/ProtectedRoute';
import WorkflowCanvas, { FIT_VIEW } from '@/components/WorkflowCanvas/WorkflowCanvas';
import WorkflowToolbar from '@/components/WorkflowToolbar/WorkflowToolbar';
import PromptInputPanel from '@/components/PromptInputPanel/PromptInputPanel';
import GraphPreviewPanel from '@/components/GraphPreviewPanel/GraphPreviewPanel';
import NodeConfigPanel from '@/components/NodeConfigPanel/NodeConfigPanel';
import { workflowApi } from '@/services/workflowApi';
import { getErrorMessage } from '@/services/api';
import { useCatalogStore } from '@/store/catalogStore';
import { useWorkflowStore } from '@/store/workflowStore';
import { toast } from '@/store/uiStore';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

const LOADING_STEPS = ['Reading your request…', 'Choosing triggers and actions…', 'Connecting the steps…', 'Validating the graph…'];

function GeneratingOverlay() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => Math.min(x + 1, LOADING_STEPS.length - 1)), 1400);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 backdrop-blur-sm dark:bg-stone-950/70" role="status">
      <div className="flex flex-col items-center gap-3">
        <span className="flex h-12 w-12 animate-pulse items-center justify-center rounded-2xl bg-brand-600 text-white">
          <SparkleIcon className="h-6 w-6" />
        </span>
        <p className="text-sm font-medium">{LOADING_STEPS[i]}</p>
      </div>
    </div>
  );
}

function Builder() {
  const router = useRouter();
  const { fitView } = useReactFlow();
  const { workflow, nodes, dirty, selectedNodeId, loadDraft, reset, toPayload, setSelectedNodeId } = useWorkflowStore();
  const loadCatalog = useCatalogStore((s) => s.loadCatalog);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const prefilled = useRef(false);

  useUnsavedChangesGuard(dirty);

  useEffect(() => {
    reset();
    loadCatalog().catch((err) => toast.error(getErrorMessage(err, 'Could not load the node catalog')));
    return () => reset();
  }, [loadCatalog, reset]);

  useEffect(() => {
    if (!prefilled.current && typeof router.query.prompt === 'string') {
      prefilled.current = true;
      setPrompt(router.query.prompt.slice(0, 2000));
    }
  }, [router.query.prompt]);

  const generate = useCallback(async () => {
    const text = prompt.trim();
    if (text.length < 3 || loading) return;
    // eslint-disable-next-line no-alert
    if (useWorkflowStore.getState().dirty && result && !window.confirm('Replace the current graph? Your edits will be lost.')) return;
    setLoading(true);
    try {
      const data = await workflowApi.generate(text);
      loadDraft({ ...data.workflow, generatedBy: data.generatedBy });
      setResult({ generatedBy: data.generatedBy, attempts: data.attempts });
      setTimeout(() => fitView({ ...FIT_VIEW, duration: 300 }), 60);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Generation failed'));
    } finally {
      setLoading(false);
    }
  }, [prompt, loading, result, loadDraft, fitView]);

  const save = async () => {
    if (!workflow || saving) return;
    setSaving(true);
    try {
      const { version, ...payload } = toPayload(); // eslint-disable-line no-unused-vars
      const saved = await workflowApi.create({ ...payload, generatedBy: workflow.generatedBy, sourcePrompt: workflow.sourcePrompt });
      useWorkflowStore.setState({ dirty: false });
      toast.success(`Saved "${saved.name}"`);
      router.push(`/workflows/${saved.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Save failed'));
      setSaving(false);
    }
  };

  const hasGraph = nodes.length > 0;

  return (
    <AppShell title="AI Builder" fullBleed>
      <div className="flex h-full flex-col">
        {hasGraph ? (
          <WorkflowToolbar
            name={workflow?.name}
            status="draft"
            dirty={dirty}
            saving={saving}
            onSave={save}
            onRun={() => {}}
            runDisabledReason="Save the workflow first, then you can run it."
          />
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          <aside className="shrink-0 space-y-6 border-b border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900 lg:w-96 lg:overflow-y-auto lg:border-b-0 lg:border-r">
            <PromptInputPanel prompt={prompt} onChange={setPrompt} onGenerate={generate} loading={loading} hasResult={Boolean(result)} />
            {result && (
              <div className="border-t border-stone-200 pt-5 dark:border-stone-800">
                <GraphPreviewPanel result={result} />
              </div>
            )}
          </aside>

          <div className="relative min-h-[60vh] min-w-0 flex-1 bg-stone-50 dark:bg-stone-950 lg:min-h-0">
            {hasGraph ? (
              <WorkflowCanvas animated={!loading} />
            ) : (
              <div className="flex h-full items-center justify-center p-8 text-center">
                <div className="max-w-sm">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-500/10">
                    <SparkleIcon className="h-6 w-6" />
                  </span>
                  <h2 className="mt-4 font-semibold">Your workflow will appear here</h2>
                  <p className="mt-1 text-sm text-stone-500">
                    Describe an automation and the AI turns it into a graph of triggers, actions, AI and logic steps you can edit before saving.
                  </p>
                </div>
              </div>
            )}
            {loading && <GeneratingOverlay />}
          </div>

          {selectedNodeId && (
            <aside className="fixed inset-y-0 right-0 z-30 w-80 border-l border-stone-200 bg-white shadow-xl dark:border-stone-800 dark:bg-stone-900 lg:static lg:z-auto lg:shadow-none" aria-label="Node configuration">
              <button
                onClick={() => setSelectedNodeId(null)}
                className="absolute right-3 top-3 z-10 rounded-md p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
                aria-label="Close node configuration"
              >
                <XIcon className="h-4 w-4" />
              </button>
              <NodeConfigPanel nodeId={selectedNodeId} />
            </aside>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export default function BuilderPage() {
  return (
    <ProtectedRoute>
      <ReactFlowProvider>
        <Builder />
      </ReactFlowProvider>
    </ProtectedRoute>
  );
}
