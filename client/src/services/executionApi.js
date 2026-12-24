import api from './api';

export const executionApi = {
  /** Queues a run of a saved workflow. -> execution */
  run: (workflowId, input) => api.post(`/workflows/${workflowId}/execute`, input ? { input } : {}).then((r) => r.data.data),
  list: (params) => api.get('/executions', { params }).then((r) => ({ items: r.data.data, meta: r.data.meta })),
  get: (id) => api.get(`/executions/${id}`).then((r) => r.data.data),
  timeline: (id) => api.get(`/executions/${id}/timeline`).then((r) => r.data.data),
  pause: (id) => api.post(`/executions/${id}/pause`).then((r) => r.data.data),
  resume: (id) => api.post(`/executions/${id}/resume`).then((r) => r.data.data),
  cancel: (id) => api.post(`/executions/${id}/cancel`).then((r) => r.data.data),
  retry: (id) => api.post(`/executions/${id}/retry`).then((r) => r.data.data),
  remove: (id) => api.delete(`/executions/${id}`).then((r) => r.data.data),
  /** Deletes every run with a finished status. -> { deleted } */
  removeAll: ({ status, workflowId }) => api.delete('/executions', { params: { status, workflowId } }).then((r) => r.data.data),
};

export const TERMINAL_STATUSES = ['COMPLETED', 'FAILED', 'CANCELLED'];
export const isTerminal = (status) => TERMINAL_STATUSES.includes(status);
