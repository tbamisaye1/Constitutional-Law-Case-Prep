/**
 * Detect whether this browser already holds enough prep to open offline
 * (iPad airplane mode after a prior Wi-Fi hydrate).
 *
 * Synced workspaces write Arguments / Notes / Cards to dedicated localStorage
 * keys and keep a library snapshot under case-prep-library-v5. Any of those
 * with real content is enough to mount the editors without waiting on /sync.
 */

import { readJson } from './persist'
import { hasPersistedArgumentsSave, WORKSPACE_DOCS } from './workspaceDocs'
import { NOTEBOOK_STORAGE_KEY } from './articleTakeaways'

export const LIBRARY_STORAGE_KEY = 'case-prep-library-v5'

function cardsHaveContent(raw) {
  if (!raw) return false
  if (Array.isArray(raw?.cards) && raw.cards.length > 0) return true
  if (Array.isArray(raw) && raw.length > 0) return true
  return false
}

function notebookHasContent(raw) {
  if (!raw || typeof raw !== 'object') return false
  // notebookWorkspace snapshot: { tree, pagesBySection }
  if (Array.isArray(raw.tree) && raw.tree.length > 0) return true
  if (raw.pagesBySection && typeof raw.pagesBySection === 'object') {
    if (Object.keys(raw.pagesBySection).length > 0) return true
  }
  if (Array.isArray(raw.pages) && raw.pages.length > 0) return true
  if (Array.isArray(raw.sections) && raw.sections.length > 0) return true
  return false
}

/**
 * @returns {boolean} True when this device can open Arguments / Notes / Cards
 *   from cache if the database is unreachable.
 */
export function hasUsableLocalWorkspaceCache() {
  const lib = readJson(LIBRARY_STORAGE_KEY, null)
  if (Array.isArray(lib?.cases) && lib.cases.length > 0) return true
  if (Array.isArray(lib?.filesMeta) && lib.filesMeta.length > 0) return true
  if (Array.isArray(lib?.annotations) && lib.annotations.length > 0) return true

  if (hasPersistedArgumentsSave(readJson(WORKSPACE_DOCS.arguments.storageKey, null))) {
    return true
  }
  if (cardsHaveContent(readJson(WORKSPACE_DOCS.cards.storageKey, null))) return true
  if (notebookHasContent(readJson(NOTEBOOK_STORAGE_KEY, null))) return true

  for (const kind of ['facts', 'openings', 'guide_edits']) {
    const raw = readJson(WORKSPACE_DOCS[kind].storageKey, null)
    if (raw && typeof raw === 'object' && Object.keys(raw).length > 0) return true
  }
  return false
}

/** Browser reports no network (iPad airplane mode, etc.). */
export function isBrowserOffline() {
  if (typeof navigator === 'undefined') return false
  return navigator.onLine === false
}
