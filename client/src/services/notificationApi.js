import api from './api';

export const notificationApi = {
  list: (params) => api.get('/notifications', { params }).then((r) => ({ items: r.data.data, unread: r.data.meta.unread })),
  markRead: (id) => api.patch(`/notifications/${id}/read`).then((r) => r.data.data),
  markAllRead: () => api.patch('/notifications/read-all').then((r) => r.data.data),
};
