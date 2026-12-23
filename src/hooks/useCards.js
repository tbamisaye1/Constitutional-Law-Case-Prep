import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { blankCard, SEED_CARDS } from '../data/cardsSeed'
import { onPageHide, readJson, writeJson } from '../lib/persist'
import { saveWorkspaceDoc, WORKSPACE_DOCS } from '../lib/workspaceDocs'

const KEY = 'case-prep-cards-v1'

/**
 * ChatGPT / edit sessions sometimes concatenated the new Article II deck onto
 * the old Katz/Carpenter set (170 + 266 = 436). Keep only a2-* when both
 * families are present so drill shows one coherent deck.
 */
function normalizeCards(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return cards
  const articleIi = cards.filter((c) => String(c?.id || '').startsWith('a2-'))
  const legacy = cards.length - articleIi.length
  if (articleIi.length > 0 && legacy > 0) {
    return articleIi
      .slice()
      .sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }))
  }
  return cards
}

function load() {
  const saved = readJson(KEY, null)
  let cards = null
  if (Array.isArray(saved?.cards)) cards = saved.cards
  else if (Array.isArray(saved)) cards = saved
  else return structuredClone(SEED_CARDS)

  const next = normalizeCards(cards)
  // Persist the cleaned deck so the next sync pushes 170, not 436.
  if (next !== cards) {
    try {
      writeJson(KEY, next)
    } catch {
      /* quota */
    }
  }
  return next
}

export function useCards() {
  const [cards, setCards] = useState(load)
  const [selectedId, setSelectedId] = useState(() => load()[0]?.id || null)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')
  const [side, setSide] = useState('all')
  const [mode, setMode] = useState('drill') // drill | edit
  const skipFirstWrite = useRef(true)
  const applyingRemote = useRef(false)

  useEffect(() => {
    if (skipFirstWrite.current) {
      skipFirstWrite.current = false
      return
    }
    if (applyingRemote.current) {
      applyingRemote.current = false
      return
    }
    saveWorkspaceDoc('cards', { cards })
  }, [cards])

  useEffect(
    () =>
      onPageHide(() => {
        if (applyingRemote.current) return
        saveWorkspaceDoc('cards', { cards }, { immediate: true })
      }),
    [cards]
  )

  useEffect(() => {
    function onHydrate(event) {
      const next = event?.detail
      if (!Array.isArray(next?.cards)) return
      applyingRemote.current = true
      setCards(normalizeCards(next.cards))
    }
    window.addEventListener(WORKSPACE_DOCS.cards.event, onHydrate)
    return () => window.removeEventListener(WORKSPACE_DOCS.cards.event, onHydrate)
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return cards.filter((c) => {
      if (kind !== 'all' && c.kind !== kind) return false
      if (side !== 'all' && c.side !== side && c.side !== 'either') return false
      if (!q) return true
      const hay = [c.label, c.front, c.back, c.cite, c.kind, c.side, ...(c.tags || [])]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [cards, query, kind, side])

  const selected = cards.find((c) => c.id === selectedId) || filtered[0] || null

  const updateCard = useCallback((id, patch) => {
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }, [])

  const addCard = useCallback(() => {
    const card = blankCard({
      kind: kind === 'all' ? 'judge_qa' : kind,
      side: side === 'all' ? 'either' : side,
    })
    setCards((prev) => [card, ...prev])
    setSelectedId(card.id)
    setMode('edit')
    return card.id
  }, [kind, side])

  const removeCard = useCallback(
    (id) => {
      setCards((prev) => prev.filter((c) => c.id !== id))
      if (selectedId === id) setSelectedId(null)
    },
    [selectedId]
  )

  return {
    cards,
    filtered,
    selected,
    selectedId: selected?.id || null,
    setSelectedId,
    query,
    setQuery,
    kind,
    setKind,
    side,
    setSide,
    mode,
    setMode,
    updateCard,
    addCard,
    removeCard,
  }
}
