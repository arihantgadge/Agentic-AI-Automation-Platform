import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

let toastSeq = 0;

/** Per-browser UI preferences (theme, hidden node palette) plus transient UI state (sidebar, toasts). */
export const useUiStore = create(
  persist(
    (set, get) => ({
      theme: 'light', // 'light' | 'dark'
      paletteHidden: false, // editor node palette, large screens only
      sidebarOpen: false, // mobile drawer
      toasts: [],

      toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
      setTheme: (theme) => set({ theme }),
      togglePaletteHidden: () => set((s) => ({ paletteHidden: !s.paletteHidden })),
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

      /** type: 'success' | 'error' | 'info' */
      toast: (message, type = 'info') => {
        toastSeq += 1;
        const id = toastSeq;
        set((s) => ({ toasts: [...s.toasts, { id, message, type }].slice(-4) }));
        setTimeout(() => get().dismissToast(id), type === 'error' ? 6000 : 3500);
      },
      dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: 'agentflow-ui',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ theme: s.theme, paletteHidden: s.paletteHidden }),
    }
  )
);

export const toast = {
  success: (m) => useUiStore.getState().toast(m, 'success'),
  error: (m) => useUiStore.getState().toast(m, 'error'),
  info: (m) => useUiStore.getState().toast(m, 'info'),
};
