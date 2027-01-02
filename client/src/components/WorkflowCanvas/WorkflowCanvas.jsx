import { useCallback } from 'react';
import { Background, BackgroundVariant, Controls, MarkerType, MiniMap, ReactFlow, useReactFlow } from '@xyflow/react';
import CustomNode from './CustomNode';
import { useCatalogStore } from '@/store/catalogStore';
import { useWorkflowStore } from '@/store/workflowStore';
import { useUiStore } from '@/store/uiStore';
import { CATEGORY_STYLES } from '@/utils/nodeIcons';

export const DRAG_MIME = 'application/agentflow-node';

/** React Flow v13 reads a plain number as pixels, so the padding needs its unit. */
export const FIT_VIEW = { padding: '12%', maxZoom: 1 };

const nodeTypes = { agentNode: CustomNode };

const defaultEdgeOptions = {
  type: 'smoothstep',
  markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
  style: { strokeWidth: 1.5 },
};

/**
 * React Flow canvas bound to the workflow store.
 * Must be rendered inside a <ReactFlowProvider>.
 */
export default function WorkflowCanvas({ readOnly = false, animated = false }) {
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect, addNode, setSelectedNodeId } =
    useWorkflowStore();
  const catalogByType = useCatalogStore((s) => s.catalogByType);
  const theme = useUiStore((s) => s.theme);
  const { screenToFlowPosition } = useReactFlow();

  const onDragOver = useCallback((event) => {
    if (!event.dataTransfer.types.includes(DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDrop = useCallback(
    (event) => {
      const nodeType = event.dataTransfer.getData(DRAG_MIME);
      if (!nodeType) return;
      event.preventDefault();
      const pos = screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: true });
      // Center the 240px-wide node on the cursor.
      addNode(nodeType, { x: pos.x - 120, y: pos.y - 28 });
    },
    [screenToFlowPosition, addNode]
  );

  const onSelectionChange = useCallback(
    ({ nodes: selected }) => setSelectedNodeId(selected.length === 1 ? selected[0].id : null),
    [setSelectedNodeId]
  );

  const isValidConnection = useCallback(
    (conn) => {
      if (conn.source === conn.target) return false;
      const target = nodes.find((n) => n.id === conn.target);
      if (!target || catalogByType[target.data.nodeType]?.category === 'trigger') return false;
      // One edge per source handle -> target pair.
      return !edges.some(
        (e) => e.source === conn.source && e.target === conn.target && (e.sourceHandle || null) === (conn.sourceHandle || null)
      );
    },
    [nodes, edges, catalogByType]
  );

  const displayEdges = animated ? edges.map((e) => ({ ...e, animated: true })) : edges;

  return (
    <ReactFlow
      nodes={nodes}
      edges={displayEdges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onSelectionChange={onSelectionChange}
      onDrop={readOnly ? undefined : onDrop}
      onDragOver={readOnly ? undefined : onDragOver}
      isValidConnection={isValidConnection}
      defaultEdgeOptions={defaultEdgeOptions}
      nodesDraggable={!readOnly}
      nodesConnectable={!readOnly}
      elementsSelectable
      deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
      snapToGrid
      snapGrid={[20, 20]}
      fitView
      fitViewOptions={FIT_VIEW}
      minZoom={0.2}
      maxZoom={2}
      // React Flow v13: forceColorMode (formerly colorMode); otherwise it follows the OS setting.
      forceColorMode={theme === 'dark' ? 'dark' : 'light'}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
      <Controls showInteractive={false} />
      <MiniMap
        pannable
        zoomable
        nodeColor={(n) => CATEGORY_STYLES[n.data?.category]?.hex || '#94a3b8'}
        className="!hidden sm:!block"
      />
    </ReactFlow>
  );
}
