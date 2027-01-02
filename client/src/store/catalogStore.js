import { create } from 'zustand';
import { workflowApi } from '@/services/workflowApi';

let loading = null;

/**
 * The node types the server offers (palette, canvas, config panel, workflow cards).
 * Kept apart from the editor's store, which needs the canvas library: pages that only show
 * icons and labels should not have to download it.
 */
export const useCatalogStore = create((set, get) => ({
  catalog: null,
  catalogByType: {},

  loadCatalog: () => {
    if (get().catalog) return Promise.resolve(get().catalog);
    loading ??= workflowApi
      .catalog()
      .then((catalog) => {
        set({ catalog, catalogByType: Object.fromEntries(catalog.nodes.map((n) => [n.type, n])) });
        return catalog;
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  },
}));
