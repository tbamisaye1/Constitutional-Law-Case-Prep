/**
 * Offline PDFs built on this device: the whole workspace as a book (each
 * opinion right behind its case notes, highlights drawn on) and the flashcards.
 *
 * pdfmake lays out the notes; pdf-lib then slots the original opinion PDFs in.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString, BlendMode, rgb } from 'pdf-lib'
import pdfMake from 'pdfmake/build/pdfmake'
import vfs from 'pdfmake/build/vfs_fonts'
import htmlToPdfmake from 'html-to-pdfmake'

pdfMake.addVirtualFileSystem(vfs)

/** Public-domain opinions shipped in /public/opinions for cases with no attached PDF. */
export const BUNDLED_OPINIONS = {
  quirin: 'quirin',
  'prize-cases': 'prize-cases',
  kyllo: 'kyllo',
  carpenter: 'carpenter',
  jones: 'jones',
  ciraolo: 'ciraolo',
  tuggle: 'tuggle',
  tafoya: 'tafoya',
  'moore-bush': 'moore-bush',
  'case-1791069393931': 'padilla',
  'case-1791243436674': 'wong-wing',
  'case-1792353455244': 'dames',
}

const TEAL = '#17565a'
const HIGHLIGHT = {
  gold: rgb(1, 0.87, 0.45),
  green: rgb(0.68, 0.91, 0.74),
  blue: rgb(0.68, 0.85, 1),
  rose: rgb(1, 0.74, 0.79),
  violet: rgb(0.83, 0.75, 0.97),
}
/** Fake links pdfmake can print; rewritten to real page jumps once the opinions are in. */
const JUMP = 'https://case-prep.invalid/'
const CARD_KINDS = { judge_qa: 'Judge questions', case_ref: 'Case references', instant: 'The instant case' }

const PAGE = {
  pageSize: { width: 486, height: 648 }, // iPad portrait shape
  pageMargins: [40, 40, 40, 44],
  defaultStyle: { font: 'Roboto', fontSize: 11.5, lineHeight: 1.25 },
  styles: {
    part: { fontSize: 12, bold: true, color: TEAL, margin: [0, 0, 0, 4] },
    title: { fontSize: 20, bold: true, margin: [0, 0, 0, 10] },
    h: { fontSize: 14, bold: true, color: TEAL, margin: [0, 14, 0, 4] },
    sub: { fontSize: 12, bold: true, color: '#8c3226', margin: [0, 10, 0, 3] },
    label: { fontSize: 9.5, bold: true, color: TEAL, margin: [0, 10, 0, 2] },
    small: { fontSize: 9.5, color: '#4c5158' },
  },
}

/** Roboto has no arrows; everything else in the notes prints as typed. */
const glyphs = (s) => String(s ?? '').replace(/[→⇒➔]/g, '->').replace(/←/g, '<-')

export function plainText(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html')
  return (doc.body.textContent || '').replace(/\u00a0/g, ' ').trim()
}

/** Shape editor and guide markup into what a printed page needs. */
function tidy(doc) {
  const retag = (el, tag, bold) => {
    const next = doc.createElement(tag)
    const inner = bold ? next.appendChild(doc.createElement('strong')) : next
    inner.append(...el.childNodes)
    el.replaceWith(next)
  }
  // The guide sets these apart with CSS; print them as run-in labels instead.
  doc.querySelectorAll('span.lab, span.kicker, span.n, span.d').forEach((el) => {
    const strong = doc.createElement('strong')
    strong.textContent = `${el.textContent.trim().replace(/[:.]$/, '')}: `
    el.replaceWith(strong)
  })
  doc.querySelectorAll('.badge').forEach((el) => el.replaceWith(` · ${el.textContent.trim()}`))
  doc.querySelectorAll('dt').forEach((el) => retag(el, 'p', true))
  doc.querySelectorAll('dd').forEach((el) => retag(el, 'p'))
  doc.querySelectorAll('dl').forEach((el) => el.replaceWith(...el.childNodes))
  // Blank editor lines would print as gaps. Innermost first, so emptied lists go too.
  ;[...doc.querySelectorAll('p,li,ul,ol,blockquote,h1,h2,h3,h4')].reverse().forEach((el) => {
    if (!el.textContent.trim()) el.remove()
  })
}

/** Editor HTML → pdfmake nodes. Returns [] for blank notes. */
function rich(html) {
  if (!plainText(html)) return []
  const doc = new DOMParser().parseFromString(glyphs(html), 'text/html')
  doc.querySelectorAll('script,style,iframe,img,svg').forEach((el) => el.remove())
  // Section ids would collide with the book's own link targets.
  doc.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'))
  doc.querySelectorAll('a[href^="#"], a:not([href])').forEach((el) => el.replaceWith(...el.childNodes))
  tidy(doc)
  return [
    htmlToPdfmake(doc.body.innerHTML, {
      window,
      removeExtraBlanks: true,
      ignoreStyles: ['font-size', 'font-family', 'line-height', 'width', 'height', 'white-space'],
      defaultStyles: {
        h1: { fontSize: 13, bold: true, marginTop: 8, marginBottom: 3 },
        h2: { fontSize: 13, bold: true, marginTop: 8, marginBottom: 3 },
        h3: { fontSize: 12, bold: true, marginTop: 6, marginBottom: 2 },
        h4: { fontSize: 11.5, bold: true, marginTop: 6, marginBottom: 2 },
        p: { margin: [0, 2, 0, 4] },
        blockquote: { margin: [12, 4, 0, 4], color: '#4c5158' },
        a: { color: TEAL },
      },
    }),
  ]
}

const text = (s, style, extra) => ({ text: glyphs(s), style, ...extra })
const labelled = (label, html) => (plainText(html) ? [text(label, 'label'), ...rich(html)] : [])
const field = (label, value) =>
  value?.trim() ? [{ text: [{ text: `${label}  `, bold: true, color: TEAL }, glyphs(value)], margin: [0, 3, 0, 3] }] : []
const joinBits = (...bits) => bits.filter(Boolean).join(' · ')

/** Same PDF attached twice (case + Articles) is printed once. */
export function dedupeFiles(files) {
  const byKey = new Map()
  const alias = {}
  const caseFirst = [...files].sort(
    (a, b) => (a.caseId === 'corpus-articles') - (b.caseId === 'corpus-articles')
  )
  for (const f of caseFirst) {
    const key = `${f.name}|${f.size}`
    if (!f.size || !byKey.has(key)) byKey.set(key, f)
    alias[f.id] = byKey.get(key)?.id ?? f.id
  }
  return { files: files.filter((f) => alias[f.id] === f.id), alias }
}

/**
 * Workspace → ordered chapters. Each chapter starts a page and may carry PDFs.
 * Pure, so the "nothing is dropped" test can read it without rendering.
 */
export function buildChapters(data, guideSections = []) {
  const { files, alias } = dedupeFiles(data.filesMeta || [])
  const titles = Object.fromEntries((data.articleTitles || []).map((t) => [t.id, t.title]))
  const fileTitle = (f) =>
    (titles[f.name] || f.name.replace(/( \(1\))?\.pdf$/i, '')).replace(/\*/g, '')
  const chapters = []
  const add = (part, title, content, pdfs = []) =>
    chapters.push({ id: `ch${chapters.length}`, part, title: title || 'Untitled', content, pdfs })

  const jump = (fileId, page, label = `p. ${page}`) => ({
    text: label,
    link: `${JUMP}${fileId}/${page}`,
    color: TEAL,
    decoration: 'underline',
  })
  const marks = (file) => {
    const out = []
    const saved = (data.pdfBookmarks || [])
      .filter((b) => (alias[b.fileId] ?? b.fileId) === file.id)
      .sort((a, b) => a.page - b.page)
    if (saved.length) out.push(text('Bookmarks', 'label'))
    for (const b of saved) out.push({ text: [glyphs(b.label), '  ', jump(file.id, b.page)] })
    const notes = (data.annotations || [])
      .filter((a) => (alias[a.fileId] ?? a.fileId) === file.id && (a.quote || a.text))
      .sort((a, b) => (a.page || 0) - (b.page || 0) || (a.rects?.[0]?.top || 0) - (b.rects?.[0]?.top || 0))
    if (notes.length) out.push(text('Highlights and margin notes', 'label'))
    for (const a of notes) {
      out.push({
        margin: [10, 3, 0, 6],
        stack: [
          ...(a.quote ? [text(`“${a.quote.replace(/^[“"]|[”"]$/g, '')}”`, undefined, { italics: true })] : []),
          ...(a.text ? [text(a.text)] : []),
          { style: 'small', text: [a.page ? jump(file.id, a.page) : 'whole document', a.topics?.length ? ` · ${glyphs(a.topics.join(', '))}` : ''] },
        ],
      })
    }
    return out
  }
  const events = (rows) =>
    rows.map((t) => ({
      margin: [0, 3, 0, 5],
      stack: [
        text(joinBits(t.date || t.year, t.label, t.page && `R. ${t.page.replace(/[, ]+$/, '')}`), undefined, { bold: true }),
        text(t.note),
      ],
    }))

  // Arguments: active draft first.
  const board = data.arguments
  for (const side of ['petitioner', 'respondent']) {
    const part = side === 'petitioner' ? 'Arguments: Petitioner' : 'Arguments: Respondent'
    const active = board?.activeDraftBySide?.[side]
    const drafts = [...(board?.draftsBySide?.[side] || [])].sort((a, b) => (b.id === active) - (a.id === active))
    for (const d of drafts) {
      const names = {}
      const body = labelled('Draft notes', d.notes)
      const point = (html) => {
        for (const m of (html || '').matchAll(/<h1[^>]*data-id="([^"]+)"[^>]*>(.*?)<\/h1>/gs)) names[m[1]] ??= plainText(m[2])
      }
      for (const s of d.sections || []) {
        names[s.id] = s.title
        point(s.notes)
        body.push(text(s.title || 'Untitled section', 'h'), ...rich(s.notes))
        for (const p of s.prongs || []) {
          names[p.id] = p.title
          point(p.notes)
          body.push(text(p.title || 'Untitled prong', 'sub'), ...rich(p.notes))
        }
      }
      for (const [id, html] of Object.entries(d.pieceScratch || {})) {
        body.push(...labelled(`Scratch: ${names[id] || 'removed point'}`, html))
      }
      if (plainText(d.scratch)) body.push(text('Scratchpad', 'h'), ...rich(d.scratch))
      add(part, d.name + (d.id === active ? ' (active draft)' : ''), body)
    }
  }
  const log = board?.practiceLog || []
  if (log.length) {
    add('Arguments', 'Practice log', log.flatMap((row) =>
      Object.entries(row)
        .filter(([k, v]) => typeof v === 'string' && v.trim() && !/id$/i.test(k))
        .flatMap(([k, v]) => labelled(k, v))
    ))
  }
  for (const side of ['petitioner', 'respondent']) {
    if (plainText(data.openings?.[side])) add('Openings', `${side[0].toUpperCase()}${side.slice(1)} opening`, rich(data.openings[side]))
  }

  // Notebook, in rail order; sections missing from the tree still print.
  const pagesBySection = { ...(data.notebook?.pagesBySection || {}) }
  const pageNodes = (pages) =>
    (pages || []).flatMap((p) => {
      const kids = pageNodes(p.children)
      return plainText(p.html) || kids.length ? [text(p.title || 'Untitled page', 'h'), ...rich(p.html), ...kids] : []
    })
  const section = (id, name) => {
    const body = pageNodes(pagesBySection[id])
    delete pagesBySection[id]
    if (body.length) add('Notebook', name, body)
  }
  const walk = (nodes, prefix) => {
    for (const n of nodes || []) {
      if (n.kind === 'section') section(n.id, prefix + n.name)
      walk(n.children, n.kind === 'section' ? prefix : `${prefix}${n.name} / `)
    }
  }
  walk(data.notebook?.tree, '')
  Object.keys(pagesBySection).forEach((id) => section(id, 'Unfiled pages'))

  // The record.
  const cases = [...(data.cases || [])].sort((a, b) => a.issue - b.issue || parseInt(a.year, 10) - parseInt(b.year, 10))
  const caseIds = new Set(cases.map((c) => c.id))
  for (const f of files.filter((x) => x.caseId === 'case-at-bar')) {
    add('The record', 'Instant case: Bronner v. United States', [jump(f.id, 1, 'Read the record'), ...marks(f)], [f])
  }
  const facts = data.facts || []
  if (facts.length) {
    add('The record', 'Facts for memorisation', facts.map((f) => ({
      margin: [0, 3, 0, 7],
      stack: [
        text(f.memoriseLine || f.text, undefined, { bold: true }),
        ...(f.memoriseLine ? [text(f.text)] : []),
        text(joinBits(f.side, f.subsection, f.source?.page && `R. ${f.source.page}`, f.source?.note), 'small'),
      ],
    })))
  }
  const timeline = data.timeline || []
  for (const [kind, title] of [['record', 'Record timeline'], ['doctrine', 'Doctrine timeline']]) {
    const rows = timeline.filter((t) => t.kind === kind)
    if (rows.length) add('The record', title, events(rows))
  }

  // Cases: notes, then the opinion itself.
  const tabNames = Object.fromEntries((data.noteTabs || []).map((t) => [t.id, t.label]))
  const LAYERS = ['overview', 'petitioner', 'respondent']
  const caseName = (id) => cases.find((c) => c.id === id)?.name || id
  const layerNodes = (id) =>
    Object.entries(data.notesByCase?.[id] || {})
      .sort(([a], [b]) => (LAYERS.indexOf(a) + 4) % 4 - (LAYERS.indexOf(b) + 4) % 4)
      .flatMap(([layer, html]) => labelled(`My notes: ${LAYERS.includes(layer) ? layer : tabNames[layer] || 'tab'}`, html))
  for (const c of cases) {
    let own = files.filter((f) => f.caseId === c.id)
    if (!own.length && BUNDLED_OPINIONS[c.id]) {
      own = [{ id: `opinion-${c.id}`, name: `${c.name}.pdf`, url: `/opinions/${BUNDLED_OPINIONS[c.id]}.pdf` }]
    }
    const caseFacts = (data.caseFacts || []).filter((f) => f.caseId === c.id)
    const history = timeline.filter((t) => t.kind === 'procedural' && t.caseId === c.id)
    add('Cases', c.name, [
      text(joinBits(c.cite, `Issue ${c.issue}`, c.usefulness), 'small'),
      ...own.map((f) => ({ text: [jump(f.id, 1, 'Read the full opinion')], margin: [0, 6, 0, 6] })),
      ...(own.length ? [] : [text('No opinion PDF is attached to this case.', 'small')]),
      ...field('Headline', c.headlineNote),
      ...field('Holding', c.holding),
      ...field('Rule', c.rule),
      ...field('For petitioner', c.usePetitioner),
      ...field('For respondent', c.useRespondent),
      ...layerNodes(c.id),
      ...(caseFacts.length ? [text('Facts', 'label'), { ul: caseFacts.map((f) => glyphs(joinBits(f.text, f.note))) }] : []),
      ...(history.length ? [text('Procedural history', 'label'), ...events(history)] : []),
      ...(data.opinions || []).filter((o) => o.caseId === c.id).flatMap((o) => [
        text(`Opinion: ${joinBits(o.kind, o.justice)}`, 'label'),
        ...field('Summary', o.summary),
        ...rich(o.bodyHtml || o.notes),
        ...(plainText(o.bodyHtml) && plainText(o.notes) !== plainText(o.bodyHtml) ? labelled('Opinion notes', o.notes) : []),
      ]),
      ...(data.cites || []).filter((q) => q.fromCaseId === c.id).flatMap((q) => [
        text(`Links to ${caseName(q.toCaseId)}`, 'label'),
        text([q.why, q.context, q.quote && `“${q.quote}”`, q.pin].filter(Boolean).join(' ')),
      ]),
      ...own.flatMap(marks),
    ], own)
  }
  for (const id of Object.keys(data.notesByCase || {})) {
    if (!caseIds.has(id) && layerNodes(id).length) add('Cases', `Notes from a removed case (${id})`, layerNodes(id))
  }

  for (const f of files.filter((x) => x.caseId !== 'case-at-bar' && !caseIds.has(x.caseId))) {
    add('Articles', fileTitle(f), [jump(f.id, 1, 'Read the full article'), ...marks(f)], [f])
  }
  for (const g of guideSections) add('Bronner guide', `${g.group}: ${g.title}`, rich(data.guideEdits?.[g.id] ?? g.html))
  return { chapters, alias }
}

function contentsPage(chapters) {
  let part = ''
  return [
    { text: 'Contents', style: 'title', pageBreak: 'before' },
    ...chapters.flatMap((c) => {
      const head = c.part === part ? [] : [text(c.part, 'part', { margin: [0, 12, 0, 3] })]
      part = c.part
      return [...head, text(c.title, undefined, { linkToDestination: c.id, margin: [10, 3, 0, 3] })]
    }),
  ]
}

async function render(title, content) {
  const bytes = await pdfMake.createPdf({ ...PAGE, info: { title }, content }).getBuffer()
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
}

/** Named destination → page index, read from the PDF pdfmake just wrote. */
function destinationPages(pdf) {
  const index = new Map(pdf.getPages().map((p, i) => [p.ref.toString(), i]))
  const found = {}
  const visit = (node) => {
    const names = node.lookupMaybe(PDFName.of('Names'), PDFArray)
    for (let i = 0; names && i < names.size(); i += 2) {
      const key = names.lookup(i).decodeText()
      const dest = names.lookup(i + 1)
      const list = dest instanceof PDFDict ? dest.lookup(PDFName.of('D'), PDFArray) : dest
      found[key] = index.get(list.get(0).toString())
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray)
    for (let i = 0; kids && i < kids.size(); i += 1) visit(kids.lookup(i, PDFDict))
  }
  visit(pdf.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('Dests'), PDFDict))
  return found
}

async function pdfBytes(file, blobs) {
  const blob = blobs[file.id]
  const bytes = blob
    ? new Uint8Array(await blob.arrayBuffer())
    : file.url
      ? new Uint8Array(await (await fetch(file.url)).arrayBuffer())
      : null
  // A missing static file comes back as index.html, so check the bytes.
  if (!bytes || String.fromCharCode(...bytes.slice(0, 4)) !== '%PDF') throw new Error('not downloaded')
  return bytes
}

function drawHighlights(pages, annotations) {
  for (const a of annotations) {
    const page = pages[a.page - 1]
    if (!page) continue
    // Rects are stored as fractions of the visible page, measured from the top.
    const box = page.getCropBox()
    for (const r of a.rects || []) {
      page.drawRectangle({
        x: box.x + r.left * box.width,
        y: box.y + box.height * (1 - r.top - r.height),
        width: r.width * box.width,
        height: r.height * box.height,
        color: HIGHLIGHT[a.color] || HIGHLIGHT.gold,
        blendMode: BlendMode.Multiply,
      })
    }
  }
}

/** Two-level PDF outline: parts, then chapters (the sidebar in Books and Files). */
function writeOutline(pdf, chapters, pageRefs) {
  const { context } = pdf
  const rootRef = context.nextRef()
  const parts = []
  for (const c of chapters) {
    if (parts.at(-1)?.title !== c.part) parts.push({ title: c.part, page: pageRefs[c.id], kids: [] })
    parts.at(-1).kids.push({ title: c.title, page: pageRefs[c.id], kids: [] })
  }
  const write = (items, parent) => {
    const refs = items.map(() => context.nextRef())
    items.forEach((item, i) => {
      const dict = context.obj({ Parent: parent, Dest: [item.page, 'Fit'] })
      dict.set(PDFName.of('Title'), PDFHexString.fromText(item.title))
      if (i) dict.set(PDFName.of('Prev'), refs[i - 1])
      if (i < refs.length - 1) dict.set(PDFName.of('Next'), refs[i + 1])
      if (item.kids.length) {
        const kids = write(item.kids, refs[i])
        dict.set(PDFName.of('First'), kids[0])
        dict.set(PDFName.of('Last'), kids.at(-1))
        dict.set(PDFName.of('Count'), context.obj(-kids.length))
      }
      context.assign(refs[i], dict)
    })
    return refs
  }
  const top = write(parts, rootRef)
  context.assign(rootRef, context.obj({ Type: 'Outlines', First: top[0], Last: top.at(-1), Count: top.length }))
  pdf.catalog.set(PDFName.of('Outlines'), rootRef)
}

/** Turn the placeholder links into page jumps, or plain text if that PDF is missing. */
function resolveJumps(pdf, pages, opened) {
  for (const page of pages) {
    const annots = page.node.Annots()
    for (let i = (annots?.size() ?? 0) - 1; i >= 0; i -= 1) {
      const link = annots.lookup(i, PDFDict)
      const uri = link.lookupMaybe(PDFName.of('A'), PDFDict)?.lookup(PDFName.of('URI'))
      const target = uri instanceof PDFString ? uri.asString() : ''
      if (!target.startsWith(JUMP)) continue
      const [id, pageNo] = target.slice(JUMP.length).split('/')
      const ref = opened[id]?.[Number(pageNo) - 1]
      if (ref) {
        link.delete(PDFName.of('A'))
        link.set(PDFName.of('Dest'), pdf.context.obj([ref, 'Fit']))
      } else {
        annots.remove(i)
      }
    }
  }
}

/**
 * @param {object} data Workspace snapshot (see readExportData in ExportDialog)
 * @param {Record<string, Blob>} blobs PDF bytes on this device, by file id
 * @returns {Promise<{ blob: Blob, pages: number, missing: string[] }>}
 */
export async function buildBook(data, blobs, guideSections, onProgress = () => {}) {
  onProgress('Laying out your notes…')
  const { chapters, alias } = buildChapters(data, guideSections)
  const front = await render('Case Prep Book', [
    { text: 'Case Prep Book', fontSize: 32, bold: true, color: TEAL, margin: [0, 170, 0, 8] },
    { text: 'Bronner v. United States' },
    text(`Exported ${new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}`, 'small'),
    ...contentsPage(chapters),
    ...chapters.flatMap((c) => [
      { ...text(c.part, 'part'), id: c.id, pageBreak: 'before' },
      text(c.title, 'title'),
      ...c.content,
    ]),
  ])
  const pdf = await PDFDocument.load(front)
  const notePages = pdf.getPages()
  const starts = destinationPages(pdf)
  const pageRefs = Object.fromEntries(chapters.map((c) => [c.id, notePages[starts[c.id]].ref]))
  const opened = {}
  const missing = []
  const total = chapters.reduce((n, c) => n + c.pdfs.length, 0)
  let done = 0
  // Back to front, so earlier chapters keep the page numbers pdfmake gave them.
  for (let i = chapters.length - 1; i >= 0; i -= 1) {
    let at = i + 1 < chapters.length ? starts[chapters[i + 1].id] : notePages.length
    for (const file of chapters[i].pdfs) {
      done += 1
      onProgress(`Adding opinions and articles (${done} of ${total})…`)
      try {
        const source = await PDFDocument.load(await pdfBytes(file, blobs))
        // Old link annotations would drag hidden copies of other pages along.
        source.getPages().forEach((p) => p.node.delete(PDFName.of('Annots')))
        const pages = await pdf.copyPages(source, source.getPageIndices())
        drawHighlights(pages, (data.annotations || []).filter((a) => (alias[a.fileId] ?? a.fileId) === file.id && a.page))
        for (const p of pages) pdf.insertPage(at++, p)
        opened[file.id] = pages.map((p) => p.ref)
      } catch (error) {
        console.warn(`Export left out ${file.name}`, error)
        missing.push(file.name.replace(/\.pdf$/i, ''))
      }
    }
  }
  onProgress('Finishing the PDF…')
  resolveJumps(pdf, notePages, opened)
  writeOutline(pdf, chapters, pageRefs)
  const bytes = await pdf.save()
  return { blob: new Blob([bytes], { type: 'application/pdf' }), pages: pdf.getPageCount(), missing }
}

/** One card per two pages: swipe for the answer, swipe again for the next card. */
export async function buildFlashcards(cards, onProgress = () => {}) {
  onProgress('Laying out your cards…')
  const kinds = [...new Set(cards.map((c) => c.kind))]
  const groups = kinds.map((k) => ({ name: CARD_KINDS[k] || k, cards: cards.filter((c) => c.kind === k) }))
  const content = [
    { text: 'Flashcards', fontSize: 32, bold: true, color: TEAL, margin: [0, 170, 0, 8] },
    { text: 'Swipe once to see the answer. Swipe again for the next card.' },
    { text: 'Contents', style: 'title', pageBreak: 'before' },
    ...groups.flatMap((g) => [
      text(`${g.name} (${g.cards.length})`, 'part', { margin: [0, 12, 0, 3] }),
      ...g.cards.map((c) => text(plainText(c.front), undefined, { linkToDestination: `card-${c.id}`, margin: [10, 3, 0, 3] })),
    ]),
    ...groups.flatMap((g) =>
      g.cards.flatMap((c, i) => {
        const head = joinBits(`${g.name} ${i + 1}/${g.cards.length}`, c.side !== 'either' && c.side, c.label)
        return [
          text(head, 'label', { pageBreak: 'before', id: `card-${c.id}` }),
          text(plainText(c.front), undefined, { fontSize: 21, bold: true, margin: [0, 110, 0, 0] }),
          text(head, 'label', { pageBreak: 'before' }),
          text(plainText(c.front), 'small'),
          { stack: rich(c.back), fontSize: 15, margin: [0, 12, 0, 10] },
          text(c.cite, 'small'),
        ]
      })
    ),
  ]
  const bytes = await render('Case Prep Flashcards', content)
  return { blob: new Blob([bytes], { type: 'application/pdf' }), pages: null, missing: [] }
}
