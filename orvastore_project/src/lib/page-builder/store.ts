/**
 * ORVA Store Page Builder v2 — Zustand State Store & Debounced History Stack
 *
 * Manages PageSchema present/past/future snapshots, selection, viewport mode,
 * debounced continuous edits (sliders/colors/text), and save/publish state.
 */

import { createStore } from "zustand/vanilla";

import {
  addBlockToSection,
  addSection,
  clearNodeResponsiveOverride,
  deleteNode,
  duplicateNode,
  moveSectionByDelta,
  reorderBlocksInSection,
  reorderSections,
  setNodeBinding,
  setNodeSetting,
  toggleSectionLock,
  toggleSectionVisibility,
} from "./tree-ops";
import type { BlockNode, Breakpoint, DynamicBinding, PageSchema, SectionNode, ThemeOverrides } from "./types";

export const MAX_PAGE_HISTORY = 50;

export type SaveStatus = "saved" | "saving" | "unsaved" | "error";

export interface UpdateDocumentOptions {
  debounceMs?: number;
  groupKey?: string;
  skipHistory?: boolean;
}

export interface PageBuilderState {
  past: PageSchema[];
  present: PageSchema;
  future: PageSchema[];
  savedSnapshot: PageSchema | null;
  selectedId: string | null;
  hoveredId: string | null;
  viewport: Breakpoint;
  saveStatus: SaveStatus;
  saveError: string | null;
  lastSavedAt: string | null;

  canUndo: () => boolean;
  canRedo: () => boolean;
  isDirty: () => boolean;

  initDocument: (doc: PageSchema, options?: { markSaved?: boolean; selectedId?: string | null }) => void;
  updateDocument: (updater: (doc: PageSchema) => PageSchema, options?: UpdateDocumentOptions) => void;
  updateThemeOverrides: (patch: ThemeOverrides, options?: UpdateDocumentOptions) => void;
  setNodeSetting: (
    nodeId: string,
    key: string,
    value: unknown,
    viewport?: Breakpoint,
    options?: UpdateDocumentOptions,
  ) => void;
  setNodeBinding: (nodeId: string, key: string, binding: DynamicBinding | null) => void;
  clearNodeOverride: (nodeId: string, key: string, viewport: Exclude<Breakpoint, "desktop">) => void;
  addSection: (section: SectionNode, index?: number) => void;
  moveSectionByDelta: (sectionId: string, delta: -1 | 1, viewport?: Breakpoint) => void;
  reorderSections: (fromIndex: number, toIndex: number, viewport?: Breakpoint) => void;
  toggleSectionVisibility: (sectionId: string) => void;
  toggleSectionLock: (sectionId: string) => void;
  duplicateNode: (nodeId: string) => void;
  deleteNode: (nodeId: string) => void;
  addBlock: (sectionId: string, block: BlockNode, index?: number) => void;
  reorderBlocks: (sectionId: string, fromIndex: number, toIndex: number) => void;
  undo: () => void;
  redo: () => void;
  flushHistory: () => void;
  selectNode: (id: string | null) => void;
  hoverNode: (id: string | null) => void;
  setViewport: (viewport: Breakpoint) => void;
  setSaveStatus: (status: SaveStatus, error?: string | null) => void;
  markSaved: (doc: PageSchema, sentBaseline?: PageSchema) => void;
  markPublished: (doc: PageSchema, sentBaseline?: PageSchema) => void;
  destroy: () => void;
}

export type PageBuilderStore = ReturnType<typeof createPageBuilderStore>;

function clonePage(doc: PageSchema): PageSchema {
  return JSON.parse(JSON.stringify(doc)) as PageSchema;
}

function serializePage(doc: PageSchema): string {
  return JSON.stringify(doc);
}

function mergeThemeOverrides(current: ThemeOverrides, patch: ThemeOverrides): ThemeOverrides {
  return {
    ...current,
    ...(patch.colors ? { colors: { ...(current.colors ?? {}), ...patch.colors } } : {}),
    ...(patch.typography ? { typography: { ...(current.typography ?? {}), ...patch.typography } } : {}),
    ...(patch.spacing ? { spacing: { ...(current.spacing ?? {}), ...patch.spacing } } : {}),
    ...(patch.radii ? { radii: { ...(current.radii ?? {}), ...patch.radii } } : {}),
    ...(patch.buttons ? { buttons: { ...(current.buttons ?? {}), ...patch.buttons } } : {}),
    ...(patch.containerMaxWidth !== undefined ? { containerMaxWidth: patch.containerMaxWidth } : {}),
  };
}

export function createPageBuilderStore(initialDocument: PageSchema) {
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingBeforeSnapshot: PageSchema | null = null;
  let pendingGroupKey: string | null = null;

  const clearPendingTimer = () => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  };

  return createStore<PageBuilderState>((set, get) => {
    const commitPendingSnapshot = () => {
      clearPendingTimer();
      const before = pendingBeforeSnapshot;
      pendingBeforeSnapshot = null;
      pendingGroupKey = null;
      if (!before) return;

      set((state) => {
        if (serializePage(before) === serializePage(state.present)) {
          return state;
        }
        const nextPast = [...state.past, before];
        if (nextPast.length > MAX_PAGE_HISTORY) {
          nextPast.shift();
        }
        return {
          past: nextPast,
          future: [],
        };
      });
    };

    return {
      past: [],
      present: clonePage(initialDocument),
      future: [],
      savedSnapshot: clonePage(initialDocument),
      selectedId: null,
      hoveredId: null,
      viewport: "desktop",
      saveStatus: "saved",
      saveError: null,
      lastSavedAt: null,

      canUndo: () => get().past.length > 0 || pendingBeforeSnapshot !== null,
      canRedo: () => get().future.length > 0,
      isDirty: () => {
        const { savedSnapshot, present } = get();
        if (!savedSnapshot) return true;
        return serializePage(present) !== serializePage(savedSnapshot);
      },

      initDocument: (doc, options) => {
        clearPendingTimer();
        pendingBeforeSnapshot = null;
        pendingGroupKey = null;
        const cloned = clonePage(doc);
        const keepSaved = options?.markSaved ?? true;
        set({
          past: [],
          present: cloned,
          future: [],
          savedSnapshot: keepSaved ? clonePage(cloned) : null,
          selectedId: options?.selectedId ?? null,
          hoveredId: null,
          saveStatus: keepSaved ? "saved" : "unsaved",
          saveError: null,
        });
      },

      updateDocument: (updater, options) => {
        const debounceMs = options?.debounceMs ?? 0;
        const skipHistory = options?.skipHistory === true;
        const groupKey = options?.groupKey ?? "__default__";

        if (skipHistory) {
          set((state) => {
            const next = clonePage(updater(clonePage(state.present)));
            return {
              present: next,
              saveStatus: "unsaved",
              saveError: null,
            };
          });
          return;
        }

        if (debounceMs > 0) {
          if (pendingBeforeSnapshot && pendingGroupKey !== groupKey) {
            commitPendingSnapshot();
          }

          if (!pendingBeforeSnapshot) {
            pendingBeforeSnapshot = clonePage(get().present);
            pendingGroupKey = groupKey;
          }

          clearPendingTimer();
          pendingTimer = setTimeout(commitPendingSnapshot, debounceMs);

          set((state) => {
            const next = clonePage(updater(clonePage(state.present)));
            return {
              present: next,
              saveStatus: "unsaved",
              saveError: null,
            };
          });
          return;
        }

        commitPendingSnapshot();

        set((state) => {
          const before = clonePage(state.present);
          const next = clonePage(updater(clonePage(state.present)));
          if (serializePage(before) === serializePage(next)) {
            return state;
          }
          const nextPast = [...state.past, before];
          if (nextPast.length > MAX_PAGE_HISTORY) {
            nextPast.shift();
          }
          return {
            past: nextPast,
            present: next,
            future: [],
            saveStatus: "unsaved",
            saveError: null,
          };
        });
      },

      updateThemeOverrides: (patch, options) => {
        get().updateDocument(
          (doc) => ({
            ...doc,
            themeOverrides: mergeThemeOverrides(doc.themeOverrides, patch),
          }),
          options,
        );
      },

      setNodeSetting: (nodeId, key, value, viewport = "desktop", options) => {
        get().updateDocument((doc) => setNodeSetting(doc, nodeId, key, value, viewport), options);
      },

      setNodeBinding: (nodeId, key, binding) => {
        get().updateDocument((doc) => setNodeBinding(doc, nodeId, key, binding));
      },

      clearNodeOverride: (nodeId, key, viewport) => {
        get().updateDocument((doc) => clearNodeResponsiveOverride(doc, nodeId, key, viewport));
      },

      addSection: (section, index) => {
        get().updateDocument((doc) => addSection(doc, section, index));
        set({ selectedId: section.id });
      },

      moveSectionByDelta: (sectionId, delta, viewport = "desktop") => {
        get().updateDocument((doc) => moveSectionByDelta(doc, sectionId, delta, viewport));
      },

      reorderSections: (fromIndex, toIndex, viewport = "desktop") => {
        get().updateDocument((doc) => reorderSections(doc, fromIndex, toIndex, viewport));
      },

      toggleSectionVisibility: (sectionId) => {
        get().updateDocument((doc) => toggleSectionVisibility(doc, sectionId));
      },

      toggleSectionLock: (sectionId) => {
        get().updateDocument((doc) => toggleSectionLock(doc, sectionId));
      },

      duplicateNode: (nodeId) => {
        get().updateDocument((doc) => duplicateNode(doc, nodeId));
      },

      deleteNode: (nodeId) => {
        get().updateDocument((doc) => deleteNode(doc, nodeId));
        if (get().selectedId === nodeId) {
          set({ selectedId: null });
        }
      },

      addBlock: (sectionId, block, index) => {
        get().updateDocument((doc) => addBlockToSection(doc, sectionId, block, index));
      },

      reorderBlocks: (sectionId, fromIndex, toIndex) => {
        get().updateDocument((doc) => reorderBlocksInSection(doc, sectionId, fromIndex, toIndex));
      },

      flushHistory: () => {
        commitPendingSnapshot();
      },

      undo: () => {
        commitPendingSnapshot();
        set((state) => {
          if (state.past.length === 0) return state;
          const nextPast = [...state.past];
          const previous = nextPast.pop();
          if (!previous) return state;
          const currentSnapshot = clonePage(state.present);
          const matchesSaved =
            state.savedSnapshot !== null && serializePage(previous) === serializePage(state.savedSnapshot);
          return {
            past: nextPast,
            present: previous,
            future: [currentSnapshot, ...state.future],
            saveStatus: matchesSaved ? "saved" : "unsaved",
            saveError: null,
          };
        });
      },

      redo: () => {
        commitPendingSnapshot();
        set((state) => {
          if (state.future.length === 0) return state;
          const [next, ...restFuture] = state.future;
          if (!next) return state;
          const currentSnapshot = clonePage(state.present);
          const matchesSaved =
            state.savedSnapshot !== null && serializePage(next) === serializePage(state.savedSnapshot);
          return {
            past: [...state.past, currentSnapshot],
            present: next,
            future: restFuture,
            saveStatus: matchesSaved ? "saved" : "unsaved",
            saveError: null,
          };
        });
      },

      selectNode: (id) => set({ selectedId: id }),
      hoverNode: (id) => set({ hoveredId: id }),
      setViewport: (viewport) => set({ viewport }),
      setSaveStatus: (saveStatus, saveError = null) => set({ saveStatus, saveError }),

      markSaved: (doc, sentBaseline) => {
        clearPendingTimer();
        pendingBeforeSnapshot = null;
        pendingGroupKey = null;
        const savedDoc: PageSchema = clonePage({ ...doc, status: "draft" });
        const hasNewerLocalEdits =
          Boolean(sentBaseline) && serializePage(get().present) !== serializePage(sentBaseline as PageSchema);
        if (hasNewerLocalEdits) {
          set({
            savedSnapshot: clonePage(savedDoc),
            saveStatus: "unsaved",
            saveError: null,
            lastSavedAt: new Date().toISOString(),
          });
          return;
        }
        set({
          present: savedDoc,
          savedSnapshot: clonePage(savedDoc),
          saveStatus: "saved",
          saveError: null,
          lastSavedAt: new Date().toISOString(),
        });
      },

      markPublished: (doc, sentBaseline) => {
        clearPendingTimer();
        pendingBeforeSnapshot = null;
        pendingGroupKey = null;
        const publishedDoc: PageSchema = clonePage({ ...doc, status: "published" });
        const hasNewerLocalEdits =
          Boolean(sentBaseline) && serializePage(get().present) !== serializePage(sentBaseline as PageSchema);
        if (hasNewerLocalEdits) {
          set({
            savedSnapshot: clonePage(publishedDoc),
            saveStatus: "unsaved",
            saveError: null,
            lastSavedAt: new Date().toISOString(),
          });
          return;
        }
        set({
          present: publishedDoc,
          savedSnapshot: clonePage(publishedDoc),
          saveStatus: "saved",
          saveError: null,
          lastSavedAt: new Date().toISOString(),
        });
      },

      destroy: () => {
        clearPendingTimer();
        pendingBeforeSnapshot = null;
        pendingGroupKey = null;
      },
    };
  });
}
