/**
 * Orchestrator: wires planner -> (per node: validation -> execution -> validation -> recovery on failure) -> monitoring.
 *
 * When @langchain/langgraph is installed the chain runs as a LangGraph StateGraph
 * (plan node -> step node looping until an outcome); otherwise the same phase functions
 * run in a plain loop. Every run reports langGraph: 'available' | 'not-installed'.
 *
 * Pure: all I/O comes in through `deps`:
 *   sink(event)                      - persist + broadcast one timeline event
 *   persist(patch)                   - save execution progress (nodeStates, plan, currentNodeId, ...)
 *   setStatus(status, extra)         - RUNNING <-> RETRYING transitions
 *   control.check()                  - 'run' | 'pause' | 'cancel'
 *   memory.set(agent, key, value, confidence)
 *   integrations.execute(provider, action, config)
 *   ai.runTask(nodeType, config)
 *   sleep(ms)                        - resolves 'done' | 'interrupted'
 */
const planner = require('./plannerAgent');
const executionAgent = require('./executionAgent');
const validation = require('./validationAgent');
const recovery = require('./recoveryAgent');
const { createMonitor } = require('./monitoringAgent');
const { getNodeDefinition } = require('../services/nodeCatalog');
const { resolveDeep, addMissingOutput } = require('../utils/templateResolver');
const { StepError } = require('../utils/StepError');

let langGraphModule;
function loadLangGraph() {
  if (langGraphModule === undefined) {
    try {
      langGraphModule = require('@langchain/langgraph');
    } catch {
      langGraphModule = null;
    }
  }
  return langGraphModule;
}

function langGraphStatus() {
  return loadLangGraph() ? 'available' : 'not-installed';
}

/** Resolves templates and parses json fields. Returns { config, unresolved }. */
function prepareConfig(def, rawConfig, context) {
  const missing = [];
  const config = {};
  def.configSchema.forEach((f) => {
    let value = rawConfig?.[f.name];
    if (value === undefined || value === null) return;
    if (f.type === 'json' && typeof value === 'string') {
      if (value.trim() === '') return;
      try {
        value = JSON.parse(value);
      } catch {
        throw new StepError('MISSING_FIELDS', `"${f.label}" is not valid JSON`);
      }
    }
    config[f.name] = resolveDeep(value, context, missing);
  });
  return { config, unresolved: [...new Set(missing)] };
}

function edgeIsActive(edge, states) {
  const src = states[edge.source];
  if (!src || src.status !== 'success') return false;
  if (!edge.sourceHandle) return true;
  return String(Boolean(src.output?.result)) === edge.sourceHandle;
}

function summarize(output) {
  const text = JSON.stringify(output ?? null);
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

/**
 * @param {{ snapshot, input, resumeStates, deps }} args
 * @returns {Promise<{ status: 'COMPLETED'|'FAILED'|'PAUSED'|'CANCELLED', output?, error?, escalated?, nodeStates, langGraph }>}
 */
async function run({ snapshot, input = {}, resumeStates = null, deps }) {
  const monitor = createMonitor(deps.sink);
  const langGraph = langGraphStatus();
  const nodeIds = new Set((snapshot.nodes || []).map((n) => n.id));
  // Workflows saved before generation repaired short templates still contain them.
  const nodes = (snapshot.nodes || []).map((n) => ({
    ...n,
    data: {
      ...n.data,
      config: Object.fromEntries(Object.entries(n.data?.config || {}).map(([name, value]) => [name, addMissingOutput(value, nodeIds)])),
    },
  }));
  const edges = snapshot.edges || [];
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // Shared mutable run state (kept out of LangGraph channels so outputs are not copied per step).
  const run = {
    states: resumeStates ? JSON.parse(JSON.stringify(resumeStates)) : {},
    context: {},
    plan: [],
    cursor: 0,
    retryCount: 0,
  };
  Object.entries(run.states).forEach(([id, s]) => {
    if (s.status === 'success') run.context[id] = s.output;
    if (s.status === 'running') run.states[id] = { ...s, status: 'pending' }; // interrupted mid-step: rerun
  });

  await monitor.emit('monitoring', resumeStates ? 'execution.resumed' : 'execution.started', {
    message: resumeStates ? 'Execution resumed' : 'Execution started',
    metadata: { langGraph, nodeCount: nodes.length },
  });

  // ---------------------------------------------------------------- phases
  async function planPhase() {
    try {
      const result = planner.plan({ nodes, edges });
      run.plan = result.plan;
      await deps.memory.set('planner', 'plan', { plan: result.plan, reasoning: result.reasoning }, result.confidence);
      await deps.persist({ plan: result.plan, plannerConfidence: result.confidence, langGraph });
      await monitor.emit('planner', 'plan.created', {
        level: result.confidence < 0.5 ? 'warning' : 'info',
        message: `Planned ${result.plan.length} step(s) with confidence ${Math.round(result.confidence * 100)}%`,
        metadata: { plan: result.plan, confidence: result.confidence, reasoning: result.reasoning },
      });
      return null;
    } catch (err) {
      await monitor.emit('planner', 'plan.failed', { level: 'error', message: err.message });
      return {
        status: 'FAILED',
        escalated: true,
        error: { code: err.code || 'PLANNING_FAILED', message: err.message, classification: recovery.classify(err), nodeId: null },
      };
    }
  }

  /** Checks for pause/cancel; returns an outcome to stop with, or null to continue. */
  async function controlOutcome(nodeId) {
    const signal = await deps.control.check();
    if (signal === 'run') return null;
    if (signal === 'pause') {
      await deps.persist({ nodeStates: run.states, currentNodeId: nodeId });
      await monitor.emit('monitoring', 'execution.paused', { level: 'warning', nodeId, message: nodeId ? `Paused before "${byId.get(nodeId)?.data.label}"` : 'Paused' });
      return { status: 'PAUSED' };
    }
    await deps.persist({ nodeStates: run.states, currentNodeId: null });
    await monitor.emit('monitoring', 'execution.cancelled', { level: 'warning', nodeId, message: 'Execution cancelled' });
    return { status: 'CANCELLED' };
  }

  /** Runs the next node in the plan; returns an outcome when the run should stop. */
  async function stepPhase() {
    // Skip nodes already finished (resume).
    while (run.cursor < run.plan.length && ['success', 'skipped'].includes(run.states[run.plan[run.cursor]]?.status)) run.cursor += 1;
    if (run.cursor >= run.plan.length) return finish();

    const nodeId = run.plan[run.cursor];
    const node = byId.get(nodeId);
    const def = getNodeDefinition(node.data.nodeType);
    const label = node.data.label || def.label;

    const stop = await controlOutcome(nodeId);
    if (stop) return stop;

    // Branching: run only when at least one incoming edge is active.
    const incomingEdges = edges.filter((e) => e.target === nodeId);
    if (def.category !== 'trigger' && !incomingEdges.some((e) => edgeIsActive(e, run.states))) {
      run.states[nodeId] = { status: 'skipped' };
      await deps.persist({ nodeStates: run.states });
      await monitor.emit('planner', 'node.skipped', { nodeId, message: `Skipped "${label}" (its branch was not taken)` });
      run.cursor += 1;
      return null;
    }

    const startedAt = Date.now();
    run.states[nodeId] = { status: 'running', attempts: run.states[nodeId]?.attempts || 0, startedAt: new Date(startedAt) };
    await deps.persist({ nodeStates: run.states, currentNodeId: nodeId });
    await monitor.emit('execution', 'node.started', { nodeId, message: `Running "${label}"`, metadata: { nodeType: node.data.nodeType } });

    let attempt = 0;
    for (;;) {
      try {
        const { config, unresolved } = prepareConfig(def, node.data.config, run.context);
        const pre = validation.validateInputs(def, config, unresolved);
        if (!pre.valid) {
          await monitor.emit('validation', 'validation.failed', { level: 'error', nodeId, message: `Input check failed for "${label}"`, metadata: pre });
          validation.fail('input', def, pre);
        }
        await monitor.emit('validation', 'validation.passed', {
          level: unresolved.length ? 'warning' : 'info',
          nodeId,
          message: unresolved.length ? `Inputs OK for "${label}", but ${unresolved.length} placeholder(s) could not be filled in` : `Inputs OK for "${label}"`,
          metadata: unresolved.length ? { unresolved } : {},
        });

        const incoming = incomingEdges
          .filter((e) => edgeIsActive(e, run.states))
          .map((e) => ({ nodeId: e.source, output: run.context[e.source] }));
        const output = await executionAgent.runNode({ node, def, config, input, incoming, deps });

        const post = validation.validateOutputs(def, output);
        if (!post.valid) {
          await monitor.emit('validation', 'validation.failed', { level: 'error', nodeId, message: `Output check failed for "${label}"`, metadata: post });
          validation.fail('output', def, post);
        }

        const durationMs = Date.now() - startedAt;
        run.states[nodeId] = { status: 'success', output, attempts: attempt + 1, startedAt: new Date(startedAt), completedAt: new Date(), durationMs };
        run.context[nodeId] = output;
        await deps.persist({ nodeStates: run.states });
        await monitor.emit('execution', 'node.completed', {
          level: 'success',
          nodeId,
          message: `Finished "${label}" in ${durationMs} ms`,
          metadata: { durationMs, output: summarize(output), provider: output?._provider, model: output?._model },
        });
        run.cursor += 1;
        return null;
      } catch (err) {
        if (err.code === 'INTERRUPTED') {
          run.states[nodeId] = { ...run.states[nodeId], status: 'pending' };
          return (await controlOutcome(nodeId)) || { status: 'PAUSED' };
        }

        const decision = recovery.decide(err, attempt);
        if (decision.decision === 'retry_with_backoff') {
          run.retryCount += 1;
          await deps.setStatus('RETRYING', { retryCount: run.retryCount });
          await monitor.emit('recovery', 'recovery.retry', {
            level: 'warning',
            nodeId,
            message: `${decision.reason}: ${err.message}`,
            metadata: { classification: decision.classification, attempt: decision.attempt, nextDelayMs: decision.nextDelayMs },
          });
          await deps.memory.set('recovery', `failures.${nodeId}`, { attempts: decision.attempt, last: err.message }, null);
          const slept = await deps.sleep(decision.nextDelayMs);
          if (slept === 'interrupted') {
            run.states[nodeId] = { ...run.states[nodeId], status: 'pending' };
            return (await controlOutcome(nodeId)) || { status: 'PAUSED' };
          }
          await deps.setStatus('RUNNING');
          attempt = decision.attempt;
          run.states[nodeId] = { ...run.states[nodeId], attempts: attempt };
          continue;
        }

        const error = { code: err.code || 'API_FAILURE', message: err.message, classification: decision.classification, nodeId };
        run.states[nodeId] = {
          status: 'failed',
          error,
          attempts: attempt + 1,
          startedAt: new Date(startedAt),
          completedAt: new Date(),
          durationMs: Date.now() - startedAt,
        };
        await deps.persist({ nodeStates: run.states });
        await monitor.emit('recovery', 'recovery.escalate', {
          level: 'error',
          nodeId,
          message: `Escalated "${label}": ${decision.reason}`,
          metadata: { classification: decision.classification, code: error.code, error: err.message },
        });
        await monitor.emit('monitoring', 'execution.failed', { level: 'error', nodeId, message: `Execution failed at "${label}": ${err.message}` });
        return { status: 'FAILED', escalated: true, error };
      }
    }
  }

  async function finish() {
    // Output = outputs of the last successful nodes (no successful node after them).
    const leaves = Object.entries(run.states)
      .filter(([id, s]) => s.status === 'success' && !edges.some((e) => e.source === id && run.states[e.target]?.status === 'success'))
      .map(([id]) => id);
    const output = Object.fromEntries(leaves.map((id) => [id, run.context[id]]));
    const skipped = Object.values(run.states).filter((s) => s.status === 'skipped').length;
    await monitor.emit('monitoring', 'execution.completed', {
      level: 'success',
      message: `Execution completed: ${run.plan.length - skipped} step(s) ran${skipped ? `, ${skipped} skipped` : ''}`,
    });
    return { status: 'COMPLETED', output };
  }

  // ---------------------------------------------------------------- drive
  let outcome;
  const lg = loadLangGraph();
  if (lg) {
    const { StateGraph, Annotation, START, END } = lg;
    const State = Annotation.Root({
      outcome: Annotation({ reducer: (_a, b) => b, default: () => null }),
    });
    const graph = new StateGraph(State)
      .addNode('planner', async () => ({ outcome: await planPhase() }))
      .addNode('step', async () => ({ outcome: await stepPhase() }))
      .addEdge(START, 'planner')
      .addConditionalEdges('planner', (s) => (s.outcome ? END : 'step'))
      .addConditionalEdges('step', (s) => (s.outcome ? END : 'step'))
      .compile();
    const final = await graph.invoke({}, { recursionLimit: nodes.length * 2 + 20 });
    outcome = final.outcome;
  } else {
    outcome = await planPhase();
    while (!outcome) outcome = await stepPhase();
  }

  return { ...outcome, nodeStates: run.states, langGraph };
}

module.exports = { run, langGraphStatus, prepareConfig };
