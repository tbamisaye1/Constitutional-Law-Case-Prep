import { useEffect, useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { exportNotes, importNotes } from '../../lib/notesInterchange'

const SCOPES = [
  { id: 'page', label: 'This page' },
  { id: 'section', label: 'This section' },
  { id: 'notebook', label: 'Whole notebook' },
]

const FORMATS = [
  { id: 'docx', label: 'Word (.docx)' },
  { id: 'drive', label: 'Google Docs (via Drive)' },
  { id: 'pdf', label: 'PDF' },
  { id: 'html', label: 'HTML' },
  { id: 'md', label: 'Markdown' },
]

/**
 * Export / Import control for the Notes canvas toolbar.
 */
export function NotesInterchangeMenu({ nb, sectionName }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const rootRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    function onDoc(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    function onKey(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function onExport(format, scope) {
    setBusy(true)
    setStatus('')
    try {
      const result = await exportNotes(format, scope, { ...nb, sectionName })
      setStatus(result.message || 'Done.')
      setOpen(false)
    } catch (err) {
      setStatus(err?.message || 'Export failed.')
    } finally {
      setBusy(false)
    }
  }

  async function onImportFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setStatus('')
    try {
      const mode = window.confirm(
        'Replace the current page with this file?\n\nOK = replace this page\nCancel = add as new page(s) in this section'
      )
      const split = !mode
      const data = await importNotes(file, { splitOnH1: split })
      if (mode) {
        nb.importPagesIntoSection([{ title: data.title || file.name, html: data.html }], {
          replaceActive: true,
        })
      } else {
        const pages =
          Array.isArray(data.pages) && data.pages.length > 1
            ? data.pages
            : [{ title: data.title || file.name.replace(/\.[^.]+$/, ''), html: data.html }]
        nb.importPagesIntoSection(pages, { replaceActive: false })
      }
      setStatus('Imported.')
      setOpen(false)
    } catch (err) {
      setStatus(err?.message || 'Import failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="notes-interchange" ref={rootRef}>
      <button
        type="button"
        className={`btn-soft${open ? ' on' : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={busy || !nb.activePage}
        onClick={() => setOpen((v) => !v)}
        title="Export or import notes"
      >
        <Download size={15} /> Export / Import
      </button>
      {open ? (
        <div className="notes-interchange-menu" role="menu">
          <div className="notes-interchange-col">
            <p className="notes-interchange-heading">Export</p>
            {SCOPES.map((scope) => (
              <div key={scope.id} className="notes-interchange-scope">
                <span className="notes-interchange-scope-label">{scope.label}</span>
                <div className="notes-interchange-formats">
                  {FORMATS.map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      className="btn-soft"
                      role="menuitem"
                      disabled={busy}
                      onClick={() => onExport(fmt.id, scope.id)}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="notes-interchange-col">
            <p className="notes-interchange-heading">Import</p>
            <p className="notes-interchange-hint">
              Word, HTML, or Markdown. Split on headings when adding new pages.
            </p>
            <button
              type="button"
              className="btn-soft"
              role="menuitem"
              disabled={busy || !nb.sectionId}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={14} /> Choose file…
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".docx,.html,.htm,.md,.markdown,text/html,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              hidden
              onChange={onImportFile}
            />
          </div>
        </div>
      ) : null}
      {status ? <span className="notes-interchange-status mono">{status}</span> : null}
    </div>
  )
}
