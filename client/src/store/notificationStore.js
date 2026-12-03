import { create } from 'zustand';
import { notificationApi } from '@/services/notificationApi';

export const useNotificationStore = create((set, get) => ({
  items: [],
  unread: 0,
  loaded: false,
  open: false,

  setOpen: (open) => set({ open }),

  load: async () => {
    try {
      const { items, unread } = await notificationApi.list({ limit: 30 });
      set({ items, unread, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },

  /** Adds one pushed by Socket.IO (`notification:new`). */
  add: (n) =>
    set((s) => (s.items.some((x) => x.id === n.id) ? s : { items: [n, ...s.items].slice(0, 50), unread: s.unread + (n.read ? 0 : 1) })),

  markRead: async (id) => {
    const target = get().items.find((n) => n.id === id);
    if (!target || target.read) return;
    set((s) => ({ items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)), unread: Math.max(0, s.unread - 1) }));
    await notificationApi.markRead(id).catch(() => {});
  },

  markAllRead: async () => {
    set((s) => ({ items: s.items.map((n) => ({ ...n, read: true })), unread: 0 }));
    await notificationApi.markAllRead().catch(() => {});
  },

  reset: () => set({ items: [], unread: 0, loaded: false, open: false }),
}));
