import { create } from 'zustand';
import { addEdge } from '@xyflow/react';
import { workflowApi } from '@/services/workflowApi';
import { defaultConfig, newNodeId } from '@/utils/graph';

/** Change types that do not alter the saved graph. */
const NON_DIRTY_CHANGES = new Set(['select', 'dimensions']);

const isDirtyChangeset = (changes) => changes.toArray().some((c) => !NON_DIRTY_CHANGES.has(c.type));

const META_FIELDS = ['id', 'name', 'description', 'tags', 'status', 'version', 'generatedBy', 'sourcePrompt', 'updatedAt', 'createdAt', 'lastExecutedAt', 'executionCount'];

const pickMeta = (wf) => Object.fromEntries(META_FIELDS.map((k) => [k, wf[k]]));

const toFlowNode = (n) => ({ id: n.id, type: 'agentNode', position: n.position, data: { ...n.data, config: { ...(n.data.config || {}) } } });

const toFlowEdge = (e) => ({
  id: e.id,
  source: e.source,
  target: e.target,
  sourceHandle: e.sourceHandle || null,
  targetHandle: e.targetHandle || null,
  label: e.label || undefined,
});

export const useWorkflowStore = create((set, get) => ({
  // ---- Node catalog (shared by palette, canvas, config panel) ----
  catalog: null,
  catalogByType: {},
  catalogError: null,

  loadCatalog: async () => {
    if (get().catalog) return get().catalog;
    try {
      const catalog = await workflowApi.catalog();
      set({ catalog, catalogByType: Object.fromEntries(catalog.nodes.map((n) => [n.type, n])), catalogError: null });
      return catalog;
    } catch (err) {
      set({ catalogError: err });
      throw err;
    }
  },

  // ---- Editor state ----
  workflow: null, // metadata only
  nodes: [],
  edges: [],
  selectedNodeId: null,
  dirty: false,

  loadWorkflow: (wf) =>
    set({
      workflow: pickMeta(wf),
      nodes: wf.nodes.map(toFlowNode),
      edges: wf.edges.map(toFlowEdge),
      selectedNodeId: null,
      dirty: false,
    }),

  /** Loads an unsaved, generated workflow into the editor (no id yet, marked dirty). */
  loadDraft: (wf) =>
    set({
      workflow: {
        id: null,
        name: wf.name,
        description: wf.description || '',
        tags: wf.tags || [],
        status: 'draft',
        version: 0,
        generatedBy: wf.generatedBy || 'manual',
        sourcePrompt: wf.sourcePrompt || '',
      },
      nodes: wf.nodes.map(toFlowNode),
      edges: wf.edges.map(toFlowEdge),
      selectedNodeId: null,
      dirty: true,
    }),

  /** After a save: take the server's metadata but keep local selection/positions. */
  markSaved: (wf) => set({ workflow: pickMeta(wf), dirty: false }),

  reset: () => set({ workflow: null, nodes: [], edges: [], selectedNodeId: null, dirty: false }),

  onNodesChange: (changes) =>
    set((s) => ({ nodes: changes.applyTo(s.nodes), dirty: s.dirty || isDirtyChangeset(changes) })),

  onEdgesChange: (changes) =>
    set((s) => ({ edges: changes.applyTo(s.edges), dirty: s.dirty || isDirtyChangeset(changes) })),

  onConnect: (connection) =>
    set((s) => {
      const id = `e_${connection.source}_${connection.sourceHandle || 'out'}_${connection.target}`;
      const edge = { ...connection, id, label: connection.sourceHandle || undefined };
      return { edges: addEdge(edge, s.edges), dirty: true };
    }),

  setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),

  /** Shows per-node execution state on the canvas (does not mark the workflow dirty). */
  setRunStatuses: (nodeStates) =>
    set((s) => ({
      nodes: s.nodes.map((n) => {
        const runStatus = nodeStates?.[n.id]?.status;
        return n.data.runStatus === runStatus ? n : { ...n, data: { ...n.data, runStatus } };
      }),
    })),

  /** Selects exactly one node (or none) on the canvas. */
  selectNode: (nodeId) =>
    set((s) => ({
      nodes: s.nodes.map((n) => (Boolean(n.selected) === (n.id === nodeId) ? n : { ...n, selected: n.id === nodeId })),
      edges: s.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      selectedNodeId: nodeId,
    })),

  addNode: (nodeType, position) => {
    const def = get().catalogByType[nodeType];
    if (!def) return null;
    const id = newNodeId();
    const node = {
      id,
      type: 'agentNode',
      position,
      selected: true,
      data: { label: def.label, nodeType, category: def.category, config: defaultConfig(def) },
    };
    set((s) => ({
      nodes: [...s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), node],
      selectedNodeId: id,
      dirty: true,
    }));
    return id;
  },

  updateNodeData: (nodeId, patch) =>
    set((s) => ({
      nodes: s.nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n)),
      dirty: true,
    })),

  updateNodeConfig: (nodeId, name, value) =>
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: { ...n.data, config: { ...n.data.config, [name]: value } } } : n
      ),
      dirty: true,
    })),

  deleteNode: (nodeId) =>
    set((s) => ({
      nodes: s.nodes.filter((n) => n.id !== nodeId),
      edges: s.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      selectedNodeId: s.selectedNodeId === nodeId ? null : s.selectedNodeId,
      dirty: true,
    })),

  updateMeta: (patch) => set((s) => ({ workflow: { ...s.workflow, ...patch }, dirty: true })),

  /** Body for PUT /workflows/:id (spec.md §8.2). */
  toPayload: () => {
    const { workflow, nodes, edges } = get();
    return {
      version: workflow.version,
      name: workflow.name,
      description: workflow.description,
      tags: workflow.tags,
      status: workflow.status,
      nodes: nodes.map((n) => ({
        id: n.id,
        type: 'agentNode',
        position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
        data: { label: n.data.label, nodeType: n.data.nodeType, category: n.data.category, config: n.data.config },
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle || null,
        targetHandle: e.targetHandle || null,
        label: typeof e.label === 'string' ? e.label : '',
      })),
    };
  },
}));
