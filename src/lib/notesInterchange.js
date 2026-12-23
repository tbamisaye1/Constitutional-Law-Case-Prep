/**
 * Notes export / import helpers.
 *
 * TipTap HTML stays the source of truth. Scopes flatten into the API payload
 * shape that /export/notes.* and /import/notes expect.
 */

import {
  exportNotesDocx,
  exportNotesDrive,
  exportNotesHtml,
  exportNotesMd,
  exportNotesPdf,
  importNotesFile,
} from '../api/client'

/** Walk section tree depth-first; yield only section nodes. */
export function walkSections(tree) {
  const out = []
  function walk(nodes) {
    for (const node of nodes || []) {
      if (node.kind === 'section') out.push(node)
      if (node.children?.length) walk(node.children)
    }
  }
  walk(tree)
  return out
}

/** Flatten nestable pages into a list (depth-first). */
export function flattenPages(nodes) {
  const out = []
  function walk(list) {
    for (const page of list || []) {
      out.push(page)
      if (page.children?.length) walk(page.children)
    }
  }
  walk(nodes)
  return out
}

/**
 * Build the JSON body for export endpoints.
 *
 * @param {'page'|'section'|'notebook'} scope
 * @param {{ tree, pagesBySection, sectionId, activePage, sectionName? }} nb
 */
export function buildExportPayload(scope, nb) {
  if (scope === 'page') {
    const page = nb.activePage
    if (!page) throw new Error('No page selected to export.')
    return {
      scope: 'page',
      title: page.title || 'Untitled page',
      page: { title: page.title || 'Untitled page', html: page.html || '<p></p>' },
    }
  }

  if (scope === 'section') {
    const sectionId = nb.sectionId
    if (!sectionId) throw new Error('No section selected to export.')
    const pages = flattenPages(nb.pagesBySection?.[sectionId] || []).map((p) => ({
      title: p.title || 'Untitled page',
      html: p.html || '<p></p>',
    }))
    const title = nb.sectionName || 'Section'
    return { scope: 'section', title, pages }
  }

  const sections = walkSections(nb.tree).map((sec) => ({
    title: sec.name || 'Section',
    pages: flattenPages(nb.pagesBySection?.[sec.id] || []).map((p) => ({
      title: p.title || 'Untitled page',
      html: p.html || '<p></p>',
    })),
  }))
  return {
    scope: 'notebook',
    title: 'Case Prep Notes',
    sections,
  }
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2_000)
}

function filenameFromDisposition(header, fallback) {
  if (!header) return fallback
  const match = /filename="([^"]+)"/i.exec(header)
  return match?.[1] || fallback
}

/**
 * @param {'docx'|'pdf'|'html'|'md'|'drive'} format
 * @param {'page'|'section'|'notebook'} scope
 */
export async function exportNotes(format, scope, nb) {
  const payload = buildExportPayload(scope, nb)
  const safe = (payload.title || 'notes').replace(/[^\w.-]+/g, '_').slice(0, 60)

  if (format === 'drive') {
    const data = await exportNotesDrive(payload)
    const bin = Uint8Array.from(atob(data.docxBase64), (c) => c.charCodeAt(0))
    triggerDownload(
      new Blob([bin], { type: data.mediaType }),
      data.filename || `${safe}.docx`
    )
    if (data.driveOpenUrl) window.open(data.driveOpenUrl, '_blank', 'noopener,noreferrer')
    return {
      ok: true,
      message: data.docsHint || 'Downloaded Word file. Upload it to Drive and open with Docs.',
    }
  }

  if (format === 'pdf') {
    const result = await exportNotesPdf(payload)
    if (result.kind === 'pdf') {
      triggerDownload(result.blob, result.filename || `${safe}.pdf`)
      return { ok: true, message: 'PDF downloaded.' }
    }
    // Print-ready HTML fallback: open a window the user can Print → PDF.
    const w = window.open('', '_blank')
    if (w) {
      w.document.open()
      w.document.write(result.html)
      w.document.close()
      setTimeout(() => {
        try {
          w.focus()
          w.print()
        } catch {
          /* user can print manually */
        }
      }, 400)
    } else {
      triggerDownload(
        new Blob([result.html], { type: 'text/html;charset=utf-8' }),
        result.filename || `${safe}.html`
      )
    }
    return {
      ok: true,
      message: result.message || 'Opened print view — choose Save as PDF in the print dialog.',
    }
  }

  const exporters = {
    docx: exportNotesDocx,
    html: exportNotesHtml,
    md: exportNotesMd,
  }
  const fn = exporters[format]
  if (!fn) throw new Error(`Unknown export format: ${format}`)
  const { blob, filename } = await fn(payload)
  triggerDownload(blob, filename || `${safe}.${format}`)
  return { ok: true, message: `Downloaded ${filename || format}.` }
}

/**
 * Import a file into TipTap HTML (+ optional multi-page split).
 */
export async function importNotes(file, { splitOnH1 = false } = {}) {
  return importNotesFile(file, { splitOnH1 })
}
