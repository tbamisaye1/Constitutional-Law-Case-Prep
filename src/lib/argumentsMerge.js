/**
 * Three-way merge for the Arguments board.
 *
 * Replaces the old "keep the longer note" merge, which let any stale copy in a
 * browser beat a newer, shorter edit made elsewhere (MCP, another device) and
 * then push the stale text back over Postgres.
 *
 * The rule per field is the standard one:
 *   - both sides agree                → that value
 *   - only one side changed from base → the changed side
 *   - both changed, differently       → remote wins, local copy is kept in the
 *                                       draft's scratch so nothing is lost
 *
 * Lists (drafts, sections, prongs) merge by id: deletions on either side stick
 * unless the other side edited that item, additions on either side are kept,
 * and order follows whichever side actually reordered.
 *
 * Pure functions over plain objects. No React, no storage.
 */

import { normalizePracticeLog } from './argumentsBoard'
import { plainTextForCompare } from './argumentsConflicts'
import { mergePieceScratch } from './pieceScratch'

const SIDES = ['petitioner', 'respondent']

/**
 * Union practice-log entries by id. Newer `at` wins when the same id appears
 * on both sides; entries only one side has are kept.
 */
export function mergePracticeLogs(base, local, remote) {
  const byId = new Map()
  for (const entry of [
    ...normalizePracticeLog(base),
    ...normalizePracticeLog(remote),
    ...normalizePracticeLog(local),
  ]) {
    const prev = byId.get(entry.id)
    if (!prev || (entry.at || 0) >= (prev.at || 0)) byId.set(entry.id, entry)
  }
  return [...byId.values()].sort((a, b) => (b.at || 0) - (a.at || 0))
}

/** Fields merged as plain values on each level. */
const DRAFT_FIELDS = ['name', 'notes', 'scratch']
const SECTION_FIELDS = ['title', 'notes']
const PRONG_FIELDS = ['title', 'notes']

/** Fields whose losing local value is worth saving into scratch. */
const RICH_FIELDS = new Set(['notes', 'scratch'])

function same(a, b) {
  if (a === b) return true
  // undefined / '' / null are the same "empty" for text fields.
  const ea = a == null || a === ''
  const eb = b == null || b === ''
  return ea && eb
}

function deepSame(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/**
 * True when the two strings look like the same edit mid-keystroke
 * (Congressoina vs Congressional). Used for title / name fields so a sync
 * heartbeat does not pop Conflicting changes while you type.
 *
 * Covers both prefix growth ("Category" → "Category 3") and a short divergent
 * suffix after a long shared stem (typo / unfinished word).
 */
export function isTypingProgress(a, b) {
  const sa = String(a ?? '')
  const sb = String(b ?? '')
  if (!sa || !sb) return false
  if (sa === sb) return true
  if (sa.startsWith(sb) || sb.startsWith(sa)) return true
  let i = 0
  const min = Math.min(sa.length, sb.length)
  while (i < min && sa[i] === sb[i]) i += 1
  // Need a real shared stem so unrelated titles do not auto-merge.
  if (i < 8) return false
  const tailA = sa.length - i
  const tailB = sb.length - i
  return tailA <= 12 && tailB <= 12
}

/**
 * Merge one scalar.
 * @returns {{value: any, conflict: boolean}}
 */
export function mergeScalar(
  base,
  local,
  remote,
  { prefer = 'remote', resolveTypingProgress = false, comparePlainText = false } = {}
) {
  if (same(local, remote)) return { value: remote ?? local, conflict: false }
  // TipTap often re-saves the same words with different HTML / &nbsp; / empty
  // paragraphs. That used to open Conflicting changes with two identical previews.
  if (comparePlainText && plainTextForCompare(local) === plainTextForCompare(remote)) {
    return { value: prefer === 'local' ? local : remote, conflict: false }
  }
  if (same(local, base)) return { value: remote, conflict: false }
  if (same(remote, base)) return { value: local, conflict: false }
  if (
    comparePlainText &&
    plainTextForCompare(local) === plainTextForCompare(base)
  ) {
    return { value: remote, conflict: false }
  }
  if (
    comparePlainText &&
    plainTextForCompare(remote) === plainTextForCompare(base)
  ) {
    return { value: local, conflict: false }
  }
  // Mid-type title: keep the longer string, no conflict UI.
  if (resolveTypingProgress && isTypingProgress(local, remote)) {
    const sa = String(local ?? '')
    const sb = String(remote ?? '')
    return { value: sa.length >= sb.length ? local : remote, conflict: false }
  }
  return { value: prefer === 'local' ? local : remote, conflict: true }
}

function byId(list) {
  const map = new Map()
  for (const item of list || []) {
    if (item && typeof item.id === 'string') map.set(item.id, item)
  }
  return map
}

function ids(list) {
  return (list || []).filter((x) => x && typeof x.id === 'string').map((x) => x.id)
}

/**
 * Order the merged ids. If remote kept base order for the shared ids, local's
 * order is the deliberate one; otherwise remote's. Items only one side has are
 * placed after their nearest predecessor in that side's list.
 */
function mergeOrder(baseIds, localIds, remoteIds, keep) {
  const common = (list) => list.filter((id) => keep.has(id))
  const baseCommon = common(baseIds).filter(
    (id) => localIds.includes(id) && remoteIds.includes(id)
  )
  const remoteCommon = common(remoteIds).filter(
    (id) => localIds.includes(id) && baseIds.includes(id)
  )
  const remoteReordered = !deepSame(baseCommon, remoteCommon)
  const primary = remoteReordered ? remoteIds : localIds
  const secondary = remoteReordered ? localIds : remoteIds

  const out = primary.filter((id) => keep.has(id))
  for (let i = 0; i < secondary.length; i += 1) {
    const id = secondary[i]
    if (!keep.has(id) || out.includes(id)) continue
    let insertAt = 0
    for (let j = i - 1; j >= 0; j -= 1) {
      const at = out.indexOf(secondary[j])
      if (at !== -1) {
        insertAt = at + 1
        break
      }
    }
    out.splice(insertAt, 0, id)
  }
  return out
}

/**
 * Generic id-keyed list merge.
 *
 * @param {Function} mergeItem (base, local, remote, path) => merged item
 * @param {Function} changedFrom (base, item) => true when item differs from base
 */
function mergeList(baseList, localList, remoteList, mergeItem, changedFrom, path, conflicts, opts) {
  const base = byId(baseList)
  const local = byId(localList)
  const remote = byId(remoteList)
  const all = new Set([...base.keys(), ...local.keys(), ...remote.keys()])
  const keep = new Set()
  const merged = new Map()

  for (const id of all) {
    const b = base.get(id)
    const l = local.get(id)
    const r = remote.get(id)
    if (l && r) {
      keep.add(id)
      merged.set(id, mergeItem(b, l, r, `${path}/${id}`, conflicts, opts))
      continue
    }
    if (!b) {
      // Added on exactly one side.
      keep.add(id)
      merged.set(id, l || r)
      continue
    }
    // Present in base, deleted on one side. Keep it only if the surviving side
    // edited it after base: an edit beats a blind delete.
    const survivor = l || r
    if (survivor && changedFrom(b, survivor)) {
      keep.add(id)
      merged.set(id, survivor)
    }
  }

  const order = mergeOrder(ids(baseList), ids(localList), ids(remoteList), keep)
  return order.map((id) => merged.get(id))
}

function mergeFields(fields, base, local, remote, path, conflicts, opts) {
  const out = { ...remote }
  for (const field of fields) {
    let fieldOpts = opts
    if (field === 'title' || field === 'name') {
      fieldOpts = { ...opts, resolveTypingProgress: true }
    } else if (RICH_FIELDS.has(field)) {
      fieldOpts = { ...opts, comparePlainText: true }
    }
    const { value, conflict } = mergeScalar(
      base?.[field],
      local?.[field],
      remote?.[field],
      fieldOpts
    )
    if (value === undefined) delete out[field]
    else out[field] = value
    if (conflict) {
      conflicts.push({
        path: `${path}.${field}`,
        field,
        local: local?.[field],
        remote: remote?.[field],
        // The text that did NOT win; this is what gets kept in scratch.
        lost: opts?.prefer === 'local' ? remote?.[field] : local?.[field],
      })
    }
  }
  return out
}

function prongChanged(base, item) {
  return !deepSame(
    PRONG_FIELDS.map((f) => base?.[f] ?? ''),
    PRONG_FIELDS.map((f) => item?.[f] ?? '')
  )
}

function sectionChanged(base, item) {
  if (prongChanged(base, item)) return true
  return !deepSame(base?.prongs || [], item?.prongs || [])
}

function draftChanged(base, item) {
  return !deepSame(base, item)
}

/** True when a draft still carries real notes (not an empty chip). */
export function draftHasNotes(draft) {
  if (!draft || typeof draft !== 'object') return false
  const texts = [draft.notes, draft.scratch]
  for (const section of draft.sections || []) {
    texts.push(section?.notes)
    for (const prong of section?.prongs || []) texts.push(prong?.notes)
  }
  for (const html of texts) {
    const plain = String(html || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (plain.length >= 12) return true
  }
  return false
}

/**
 * Re-add drafts that still have notes when a wipe-style merge dropped them.
 * Empty stubs stay gone so intentional trash of blank chips still works.
 * Tombstoned ids (user hit Delete) stay gone even when they still have notes.
 */
function rescueContentfulDrafts(merged, localList, remoteList, removedIds = new Set()) {
  const seen = new Set(ids(merged))
  const out = [...(merged || [])]
  for (const draft of [...(remoteList || []), ...(localList || [])]) {
    if (!draft || typeof draft.id !== 'string' || seen.has(draft.id)) continue
    if (removedIds.has(draft.id)) continue
    if (!draftHasNotes(draft)) continue
    seen.add(draft.id)
    out.push(draft)
  }
  return out
}

function mergeRemovedDraftIds(baseList, localList, remoteList, keptIds) {
  const removed = new Set([
    ...(baseList || []),
    ...(localList || []),
    ...(remoteList || []),
  ])
  // Still present on the merged board → not deleted (undo / re-add).
  for (const id of keptIds) removed.delete(id)
  return [...removed]
}

function mergeProng(base, local, remote, path, conflicts, opts) {
  return mergeFields(PRONG_FIELDS, base, local, remote, path, conflicts, opts)
}

function mergeSection(base, local, remote, path, conflicts, opts) {
  const out = mergeFields(SECTION_FIELDS, base, local, remote, path, conflicts, opts)
  out.prongs = mergeList(
    base?.prongs,
    local?.prongs,
    remote?.prongs,
    mergeProng,
    prongChanged,
    path,
    conflicts,
    opts
  )
  return out
}

function mergeDraft(base, local, remote, path, conflicts, opts) {
  const out = mergeFields(DRAFT_FIELDS, base, local, remote, path, conflicts, opts)
  const pieceScratch = mergePieceScratch(base?.pieceScratch, local?.pieceScratch, remote?.pieceScratch)
  if (pieceScratch) out.pieceScratch = pieceScratch
  else delete out.pieceScratch
  out.sections = mergeList(
    base?.sections,
    local?.sections,
    remote?.sections,
    mergeSection,
    sectionChanged,
    path,
    conflicts,
    opts
  )
  const removed = new Set([
    ...(local?.removedOutlineIds || []),
    ...(remote?.removedOutlineIds || []),
  ])
  // An id that is present in the merged outline cannot also be "removed"
  // (undo / re-add after delete).
  for (const section of out.sections) {
    removed.delete(section.id)
    for (const prong of section.prongs || []) removed.delete(prong.id)
  }
  if (removed.size) out.removedOutlineIds = [...removed]
  else delete out.removedOutlineIds
  const seed = Math.max(Number(local?.seedVersion) || 0, Number(remote?.seedVersion) || 0)
  if (seed) out.seedVersion = seed
  return out
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function labelForConflict(conflict, draft) {
  // Paths look like /side/draftId[/sectionId[/prongId]].field
  const lastId = conflict.path.split('/').pop().split('.')[0]
  const section = (draft.sections || []).find((s) => s.id === lastId)
  if (section) return `section "${section.title || lastId}"`
  for (const s of draft.sections || []) {
    const prong = (s.prongs || []).find((p) => p.id === lastId)
    if (prong) return `prong "${prong.title || lastId}"`
  }
  return 'whole-draft notes'
}

/**
 * Put the losing local text of every conflict at the top of the draft scratch,
 * so a double edit never silently drops words.
 */
function conflictBlocks(draft, mine, at) {
  const stamp = new Date(at).toISOString().slice(0, 16).replace('T', ' ')
  return mine
    .filter((c) => c.field !== 'scratch')
    .map((c) => {
      const label = labelForConflict(c, draft)
      const lost = c.lost !== undefined ? c.lost : c.local
      const body = RICH_FIELDS.has(c.field) ? lost || '<p></p>' : `<p>${escapeHtml(lost)}</p>`
      return `<blockquote><p><strong>Other version kept · ${escapeHtml(label)} · ${c.field} · ${stamp}</strong></p>${body}</blockquote>`
    })
    .join('')
}

/**
 * Keep the losing text of every conflict at the END of the draft scratch, so
 * a double edit never silently drops words and never buries the user's own
 * scratch notes under it.
 */
function stashConflicts(draft, conflicts, at) {
  const mine = conflicts.filter((c) => c.path.startsWith(`/${draft.__side}/${draft.id}`))
  if (!mine.length) return draft
  const stamp = new Date(at).toISOString().slice(0, 16).replace('T', ' ')
  let scratch = draft.scratch || ''
  // Scratch itself conflicted: keep both, the other copy below.
  const scratchConflict = mine.find((c) => c.field === 'scratch')
  const lostScratch = scratchConflict
    ? scratchConflict.lost !== undefined
      ? scratchConflict.lost
      : scratchConflict.local
    : ''
  if (lostScratch) {
    scratch = `${scratch}<p><strong>Other copy of scratch · ${stamp}</strong></p>${lostScratch}`
  }
  const blocks = conflictBlocks(draft, mine, at)
  if (blocks) scratch = `${scratch}${blocks}`
  return { ...draft, scratch }
}

/**
 * Merge three normalized boards.
 *
 * @param {object|null} base   Last server board this device saw/acknowledged.
 * @param {object} local       This device's board.
 * @param {object} remote      Board just pulled from the server.
 * @param {{now?: number}} options
 * @returns {{board: object, conflicts: object[]}} board has draftsBySide +
 *   activeDraftBySide; everything else is taken from remote.
 */
export function mergeArgumentsBoards(base, local, remote, { now = Date.now() } = {}) {
  if (!base || !local) return { board: remote, conflicts: [] }
  const conflicts = []
  const draftsBySide = {}
  const removedDraftIdsBySide = {}
  for (const side of SIDES) {
    const localList = local.draftsBySide?.[side]
    const remoteList = remote.draftsBySide?.[side]
    const removed = new Set([
      ...(base?.removedDraftIdsBySide?.[side] || []),
      ...(local?.removedDraftIdsBySide?.[side] || []),
      ...(remote?.removedDraftIdsBySide?.[side] || []),
    ])
    const merged = mergeList(
      base.draftsBySide?.[side],
      localList,
      remoteList,
      mergeDraft,
      draftChanged,
      `/${side}`,
      conflicts
    ).filter((draft) => draft && !removed.has(draft.id))
    const rescued = rescueContentfulDrafts(merged, localList, remoteList, removed)
    draftsBySide[side] = rescued.map((draft) => {
      const stashed = stashConflicts({ ...draft, __side: side }, conflicts, now)
      delete stashed.__side
      return stashed
    })
    if (!draftsBySide[side].length) {
      draftsBySide[side] = (remoteList || localList || []).filter(
        (draft) => draft && !removed.has(draft.id)
      )
    }
    removedDraftIdsBySide[side] = mergeRemovedDraftIds(
      base?.removedDraftIdsBySide?.[side],
      local?.removedDraftIdsBySide?.[side],
      remote?.removedDraftIdsBySide?.[side],
      ids(draftsBySide[side])
    )
  }
  const activeDraftBySide = {}
  for (const side of SIDES) {
    const wanted = local.activeDraftBySide?.[side] ?? remote.activeDraftBySide?.[side]
    activeDraftBySide[side] = draftsBySide[side].some((d) => d.id === wanted)
      ? wanted
      : draftsBySide[side][0]?.id ?? null
  }
  return {
    board: {
      ...remote,
      draftsBySide,
      activeDraftBySide,
      removedDraftIdsBySide,
      practiceLog: mergePracticeLogs(base?.practiceLog, local?.practiceLog, remote?.practiceLog),
    },
    conflicts,
  }
}

/** Only the content that syncs: used to compare boards and store bases. */
export function boardContent(board) {
  return {
    draftsBySide: board?.draftsBySide || { petitioner: [], respondent: [] },
    activeDraftBySide: board?.activeDraftBySide || {},
    removedDraftIdsBySide: board?.removedDraftIdsBySide || {
      petitioner: [],
      respondent: [],
    },
    practiceLog: normalizePracticeLog(board?.practiceLog),
  }
}

/**
 * Three-way merge of a single draft. Used by the page editor when the stored
 * draft changes underneath text the user is still typing.
 *
 * @returns {{draft: object, conflicts: object[]}}
 */
export function mergeDrafts(base, local, remote, { now = Date.now(), prefer = 'remote' } = {}) {
  if (!base) return { draft: remote, conflicts: [], stashHtml: '' }
  const conflicts = []
  const merged = mergeDraft(base, local, remote, `/page/${remote.id}`, conflicts, { prefer })
  // Returned separately so the page can APPEND it to scratch instead of
  // rewriting scratch from a copy that may be stale.
  const stashHtml = conflictBlocks(merged, conflicts, now)
  return { draft: merged, conflicts, stashHtml }
}
