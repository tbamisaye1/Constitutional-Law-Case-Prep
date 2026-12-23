import { beforeEach, describe, expect, it, vi } from 'vitest'

const memory = new Map()
vi.stubGlobal('localStorage', {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  clear: () => memory.clear(),
})

const {
  hasUsableLocalWorkspaceCache,
  isBrowserOffline,
  LIBRARY_STORAGE_KEY,
} = await import('./offlineCache')
const { NOTEBOOK_STORAGE_KEY } = await import('./articleTakeaways')
const { WORKSPACE_DOCS } = await import('./workspaceDocs')

describe('hasUsableLocalWorkspaceCache', () => {
  beforeEach(() => {
    memory.clear()
  })

  it('is false on an empty browser', () => {
    expect(hasUsableLocalWorkspaceCache()).toBe(false)
  })

  it('is true when the library snapshot has cases', () => {
    localStorage.setItem(
      LIBRARY_STORAGE_KEY,
      JSON.stringify({ cases: [{ id: 'hamdi' }] })
    )
    expect(hasUsableLocalWorkspaceCache()).toBe(true)
  })

  it('is true when Arguments were saved on this device', () => {
    localStorage.setItem(
      WORKSPACE_DOCS.arguments.storageKey,
      JSON.stringify({
        draftsBySide: { petitioner: [{ id: 'main', sections: [] }], respondent: [] },
        activeDraftBySide: { petitioner: 'main', respondent: null },
      })
    )
    expect(hasUsableLocalWorkspaceCache()).toBe(true)
  })

  it('is true when flashcards exist', () => {
    localStorage.setItem(
      WORKSPACE_DOCS.cards.storageKey,
      JSON.stringify({ cards: [{ id: 'c1', front: 'Holding?' }] })
    )
    expect(hasUsableLocalWorkspaceCache()).toBe(true)
  })

  it('is true when the notebook has a tree', () => {
    localStorage.setItem(
      NOTEBOOK_STORAGE_KEY,
      JSON.stringify({ tree: [{ id: 's1', title: 'Notes' }], pagesBySection: {} })
    )
    expect(hasUsableLocalWorkspaceCache()).toBe(true)
  })
})

describe('isBrowserOffline', () => {
  it('reads navigator.onLine', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis.navigator || {}, 'onLine')
    vi.stubGlobal('navigator', { onLine: false })
    expect(isBrowserOffline()).toBe(true)
    vi.stubGlobal('navigator', { onLine: true })
    expect(isBrowserOffline()).toBe(false)
    if (desc) {
      Object.defineProperty(navigator, 'onLine', desc)
    }
  })
})
