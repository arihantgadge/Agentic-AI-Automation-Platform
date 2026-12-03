import api from './api';

export const workflowApi = {
  dashboard: () => api.get('/workflows/dashboard').then((r) => r.data.data),
  catalog: () => api.get('/workflows/catalog').then((r) => r.data.data),
  list: (params) => api.get('/workflows', { params }).then((r) => ({ items: r.data.data, meta: r.data.meta })),
  get: (id) => api.get(`/workflows/${id}`).then((r) => r.data.data),
  create: (payload) => api.post('/workflows', payload).then((r) => r.data.data),
  /** -> { workflow, generatedBy, attempts, saved }. AI calls can be slow, so allow 90s. */
  generate: (prompt, { save = false } = {}) =>
    api.post('/workflows/generate', { prompt, save }, { timeout: 90000 }).then((r) => r.data.data),
  update: (id, payload) => api.put(`/workflows/${id}`, payload).then((r) => r.data.data),
  duplicate: (id) => api.post(`/workflows/${id}/duplicate`).then((r) => r.data.data),
  remove: (id) => api.delete(`/workflows/${id}`).then((r) => r.data.data),
};
