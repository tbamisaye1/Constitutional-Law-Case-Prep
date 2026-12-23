/**
 * Merge two OneNote-shaped notebook snapshots so a smaller sync payload
 * cannot erase sections that still exist (with pages) on the other side.
 *
 * Shared ids prefer `primary` (usually the newer sync winner). Section ids that
 * exist only on `secondary` are kept when they still carry pages.
 */

function clone(value) {
  return structuredClone(value)
}

function indexTree(nodes, map = new Map()) {
  for (const node of nodes || []) {
    if (!node?.id) continue
    map.set(node.id, node)
    if (node.children?.length) indexTree(node.children, map)
  }
  return map
}

function mergeChildren(primaryChildren, secondaryChildren) {
  const primary = Array.isArray(primaryChildren) ? primaryChildren : []
  const secondary = Array.isArray(secondaryChildren) ? secondaryChildren : []
  const byId = new Map()
  const order = []

  for (const node of primary) {
    if (!node?.id) continue
    byId.set(node.id, clone(node))
    order.push(node.id)
  }

  for (const node of secondary) {
    if (!node?.id) continue
    if (!byId.has(node.id)) {
      byId.set(node.id, clone(node))
      order.push(node.id)
      continue
    }
    const existing = byId.get(node.id)
    if ((existing.kind === 'group' || node.kind === 'group') && (existing.children || node.children)) {
      existing.children = mergeChildren(existing.children || [], node.children || [])
    }
  }

  return order.map((id) => byId.get(id))
}

function sectionHasPages(pagesBySection, sectionId) {
  const pages = pagesBySection?.[sectionId]
  return Array.isArray(pages) && pages.length > 0
}

/**
 * Duplicate ids across different parents break react-arborist selection
 * (two rows highlight, pages look "muddled"). Keep the first occurrence;
 * drop later empty copies. If a later copy somehow has exclusive pages,
 * give it a fresh id instead of sharing.
 */
export function dedupeNotebookTreeIds(tree, pagesBySection = {}) {
  const pages = { ...(pagesBySection || {}) }
  const seen = new Set()
  let seq = 0

  function freshId(kind) {
    seq += 1
    const prefix = kind === 'group' ? 'grp' : 'sec'
    return `${prefix}-dedupe-${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 7)}`
  }

  function walk(nodes) {
    const out = []
    for (const node of nodes || []) {
      if (!node || typeof node !== 'object') continue
      let next = { ...node }
      if (Array.isArray(next.children)) {
        next = { ...next, children: walk(next.children) }
      }
      const id = next.id
      if (typeof id !== 'string' || !id) {
        out.push(next)
        continue
      }
      if (!seen.has(id)) {
        seen.add(id)
        out.push(next)
        continue
      }
      // Second+ node with this id. Page bags belong to the first section;
      // looking them up here would wrongly "rescue" empty ghosts.
      if (next.kind === 'section') continue
      if (next.kind === 'group' && !(next.children || []).length) continue
      // Non-empty duplicate group: keep children under a fresh group id.
      const newId = freshId('group')
      next = { ...next, id: newId }
      seen.add(newId)
      out.push(next)
    }
    return out
  }

  const nextTree = walk(tree || [])
  const kept = indexTree(nextTree)
  for (const sectionId of Object.keys(pages)) {
    if (!kept.has(sectionId)) delete pages[sectionId]
  }
  return { tree: nextTree, pagesBySection: pages }
}

/**
 * @param {{ tree?: object[], pagesBySection?: Record<string, object[]> }} primary
 * @param {{ tree?: object[], pagesBySection?: Record<string, object[]> }} secondary
 */
export function mergeNotebookSnapshots(primary, secondary) {
  const primaryTree = primary?.tree || []
  const secondaryTree = secondary?.tree || []
  const primaryPages = primary?.pagesBySection || {}
  const secondaryPages = secondary?.pagesBySection || {}

  const mergedTree = mergeChildren(primaryTree, secondaryTree)
  const primaryIds = indexTree(primaryTree)
  const secondaryIds = indexTree(secondaryTree)

  // Drop secondary-only empty stubs that primary intentionally lacks, but keep
  // any secondary-only section that still has pages (the wipe case).
  function pruneEmptySecondaryOnly(nodes) {
    const out = []
    for (const node of nodes || []) {
      const next = { ...node }
      if (next.children) next.children = pruneEmptySecondaryOnly(next.children)
      const onlySecondary = secondaryIds.has(next.id) && !primaryIds.has(next.id)
      if (onlySecondary && next.kind === 'section' && !sectionHasPages(secondaryPages, next.id)) {
        continue
      }
      if (onlySecondary && next.kind === 'group' && !(next.children || []).length) {
        continue
      }
      out.push(next)
    }
    return out
  }

  const tree = pruneEmptySecondaryOnly(mergedTree)
  const keptIds = indexTree(tree)

  const pagesBySection = { ...secondaryPages, ...primaryPages }
  for (const [sectionId, pages] of Object.entries(secondaryPages)) {
    if (!keptIds.has(sectionId)) {
      delete pagesBySection[sectionId]
      continue
    }
    const primaryList = primaryPages[sectionId]
    if ((!primaryList || primaryList.length === 0) && pages?.length) {
      pagesBySection[sectionId] = clone(pages)
    }
  }
  // Drop page bags for sections that are not in the merged tree.
  for (const sectionId of Object.keys(pagesBySection)) {
    if (!keptIds.has(sectionId)) delete pagesBySection[sectionId]
  }

  return dedupeNotebookTreeIds(tree, pagesBySection)
}
