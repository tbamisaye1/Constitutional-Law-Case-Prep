import { useEffect, useRef, useState } from 'react'
import { BookDown, X } from 'lucide-react'
import { getCaseLibraryStore, useCaseLibrary } from '../hooks/useCaseLibrary'
import { guideSections } from '../data/guideCopy'
import { FLUSH_EDITORS_EVENT } from '../lib/editorFlush'
import { flushWorkspaceDocSaves, workspaceDocRowsFromLocal } from '../lib/workspaceDocs'
import { flushNotebookSnapshotSave, notebookRowsFromLocal } from '../lib/notebookWorkspace'

/** Everything the PDFs print, including text still sitting in an open editor. */
function readExportData() {
  window.dispatchEvent(new Event(FLUSH_EDITORS_EVENT))
  flushWorkspaceDocSaves()
  flushNotebookSnapshotSave()
  const store = getCaseLibraryStore()
  const doc = (kind, collection) => workspaceDocRowsFromLocal(kind)[0] || store[collection]?.[0]
  return {
    ...store,
    arguments: doc('arguments', 'argumentsBoard'),
    openings: doc('openings', 'openings'),
    facts: doc('facts', 'factsBoard')?.facts || [],
    cards: doc('cards', 'cardsBoard')?.cards || [],
    guideEdits: doc('guide_edits', 'guideEdits')?.edits || {},
    notebook: notebookRowsFromLocal()[0] || store.notebook?.[0],
  }
}

/** Export the workspace as PDFs that open with no Wi-Fi. */
export function ExportDialog({ open, onClose }) {
  const { blobs, filesMeta } = useCaseLibrary()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const closeRef = useRef(null)
  const waiting = filesMeta.filter((f) => f.stored && !blobs[f.id]).length

  useEffect(() => {
    if (!open) return undefined
    closeRef.current?.focus()
    function onKey(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => () => result && URL.revokeObjectURL(result.url), [result])

  if (!open) return null

  async function run(kind) {
    setBusy(true)
    setError('')
    setResult(null)
    setStatus('Starting…')
    try {
      // Loaded on demand: the PDF libraries are bigger than the rest of the app.
      const { buildBook, buildFlashcards } = await import('../lib/exportBook')
      const data = readExportData()
      const built =
        kind === 'book'
          ? await buildBook(data, blobs, guideSections, setStatus)
          : await buildFlashcards(data.cards, setStatus)
      const name = kind === 'book' ? 'Case Prep Book.pdf' : 'Case Prep Flashcards.pdf'
      const file = new File([built.blob], name, { type: 'application/pdf' })
      setResult({ ...built, name, file, url: URL.createObjectURL(file) })
      setStatus('')
    } catch (err) {
      console.error('Export failed', err)
      setStatus('')
      setError(`Export failed: ${err?.message || 'unknown error'}. Your notes are not affected.`)
    } finally {
      setBusy(false)
    }
  }

  // iPad: the share sheet is what offers Books, Files and GoodNotes.
  const canShare = Boolean(
    result && navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [result.file] })
  )

  async function share() {
    try {
      await navigator.share({ files: [result.file] })
    } catch (err) {
      if (err?.name !== 'AbortError') setError('Sharing did not work. Use Download instead.')
    }
  }

  return (
    <div className="login-modal-root" role="presentation">
      <button type="button" className="login-modal-backdrop" aria-label="Close export" onClick={onClose} />
      <div className="login-modal export-modal" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <div className="login-modal-head">
          <div className="login-modal-mark" aria-hidden>
            <BookDown size={18} strokeWidth={1.75} />
          </div>
          <button ref={closeRef} type="button" className="icon-btn soft login-modal-close" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <h2 id="export-title">Export for offline reading</h2>
        <p className="login-modal-lede">Makes a PDF on this device that you can read without Wi-Fi.</p>

        <div className="export-choice">
          <div>
            <strong>Case Prep Book</strong>
            <span>Arguments, notebook, facts and guide, plus every case with its full opinion and your highlights.</span>
          </div>
          <button type="button" className="btn-ink" disabled={busy} onClick={() => run('book')}>
            Make book
          </button>
        </div>
        <div className="export-choice">
          <div>
            <strong>Flashcards</strong>
            <span>One card at a time. Swipe to see the answer.</span>
          </div>
          <button type="button" className="btn-ink" disabled={busy} onClick={() => run('cards')}>
            Make cards
          </button>
        </div>

        {waiting && !busy && !result ? (
          <p className="export-note">
            {waiting} PDF{waiting === 1 ? ' is' : 's are'} still downloading to this device. Wait a moment to get a complete book.
          </p>
        ) : null}
        <p className="export-note" role="status">{status}</p>
        {error ? <p className="login-modal-error" role="alert">{error}</p> : null}

        {result ? (
          <div className="export-ready">
            <strong>{result.name} is ready</strong>
            <span>
              {result.pages ? `${result.pages.toLocaleString()} pages, ` : ''}
              {(result.blob.size / 1e6).toFixed(1)} MB
            </span>
            {result.missing.length ? (
              <span>Left out because the PDF is not on this device: {result.missing.join('; ')}. Connect to Wi-Fi and export again to include them.</span>
            ) : null}
            <div className="login-modal-actions">
              <a className="btn-ghost" href={result.url} download={result.name}>Download</a>
              {canShare ? (
                <button type="button" className="btn-ink" onClick={share}>Save to Books or Files</button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
