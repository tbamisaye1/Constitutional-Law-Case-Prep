import { useEffect, useMemo, useState } from 'react'
import {
  applyConflictChoices,
  clearPendingConflicts,
  conflictLabel,
  conflictPreview,
  CONFLICTS_EVENT,
  describeConflictDiff,
  isPhantomConflict,
  readPendingConflicts,
} from '../../lib/argumentsConflicts'
import { isTypingProgress } from '../../lib/argumentsMerge'
import { normalizeArgumentsBoard } from '../../lib/argumentsBoard'
import {
  rememberArgumentsBase,
  saveWorkspaceDoc,
  WORKSPACE_DOCS,
} from '../../lib/workspaceDocs'
import { useAuth } from '../../auth/AuthContext'
import { forceSaveArguments, reloadFromDatabase } from '../../hooks/useCaseLibrary'

function publishBoard(board) {
  const normalized = normalizeArgumentsBoard(board)
  saveWorkspaceDoc('arguments', normalized, { immediate: true })
  try {
    window.dispatchEvent(
      new CustomEvent(WORKSPACE_DOCS.arguments.event, { detail: normalized })
    )
  } catch {
    /* tests */
  }
  return normalized
}

/**
 * Side-by-side conflicting Arguments fields. Pick yours or the other version
 * per field, or take one whole board.
 */
export function ConflictReview({ open: openProp, onClose }) {
  const { canEdit, setLoginOpen } = useAuth()
  const [pending, setPending] = useState(() => readPendingConflicts())
  const [choices, setChoices] = useState({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    function onUpdate(event) {
      setPending(event?.detail || readPendingConflicts())
    }
    window.addEventListener(CONFLICTS_EVENT, onUpdate)
    return () => window.removeEventListener(CONFLICTS_EVENT, onUpdate)
  }, [])

  useEffect(() => {
    if (!pending?.conflicts?.length) {
      setChoices({})
      return
    }
    // Markup-only leftovers from an older session: dismiss without a panel.
    const real = pending.conflicts.filter((c) => !isPhantomConflict(c))
    if (!real.length) {
      clearPendingConflicts()
      setPending(null)
      setChoices({})
      return
    }
    if (real.length !== pending.conflicts.length) {
      setPending({ ...pending, conflicts: real })
      return
    }
    // Typing-progress title conflicts (Congressoina vs Congressional): keep the
    // longer side automatically so a sync heartbeat does not block normal saves.
    const onlyTypingTitles = pending.conflicts.every((c) => {
      const field = c.field || String(c.path || '').split('.').pop()
      return (
        (field === 'title' || field === 'name') &&
        isTypingProgress(c.local, c.remote)
      )
    })
    if (onlyTypingTitles) {
      const auto = {}
      for (const c of pending.conflicts) {
        const localLen = String(c.local ?? '').length
        const remoteLen = String(c.remote ?? '').length
        auto[c.path] = localLen >= remoteLen ? 'local' : 'remote'
      }
      try {
        publishBoard(applyConflictChoices(pending.merged, pending.conflicts, auto))
        clearPendingConflicts()
        setPending(null)
        setChoices({})
      } catch {
        /* fall through to manual UI */
      }
      return
    }
    setChoices((prev) => {
      const next = { ...prev }
      for (const c of pending.conflicts) {
        if (next[c.path]) continue
        const field = c.field || String(c.path || '').split('.').pop()
        if (
          (field === 'title' || field === 'name') &&
          String(c.local ?? '').length > String(c.remote ?? '').length
        ) {
          next[c.path] = 'local'
        } else {
          next[c.path] = 'remote'
        }
      }
      return next
    })
  }, [pending])

  const rows = useMemo(() => {
    if (!pending?.conflicts?.length) return []
    const board = pending.merged || pending.remote || pending.local
    return pending.conflicts.map((conflict) => ({
      conflict,
      label: conflictLabel(conflict, board),
      localPreview: conflictPreview(conflict.local),
      remotePreview: conflictPreview(conflict.remote),
      diff: describeConflictDiff(conflict.local, conflict.remote),
    }))
  }, [pending])

  const visible = openProp || Boolean(pending?.conflicts?.length)
  if (!visible || !pending?.conflicts?.length) return null

  async function applyFieldChoices() {
    if (busy) return
    if (!canEdit) {
      setLoginOpen(true)
      return
    }
    setBusy(true)
    setNote('')
    try {
      publishBoard(applyConflictChoices(pending.merged, pending.conflicts, choices))
      clearPendingConflicts()
      setPending(null)
      setNote('Kept your field choices on this device. Sync will push them when ready.')
      onClose?.()
    } catch (error) {
      setNote(error?.message || 'Could not apply choices.')
    } finally {
      setBusy(false)
    }
  }

  async function useMine() {
    if (busy || !pending.local) return
    if (!canEdit) {
      setLoginOpen(true)
      return
    }
    const ok = window.confirm(
      'Replace the merged board with this tab’s version and force-save it to the database? The other version stays in revision history.'
    )
    if (!ok) return
    setBusy(true)
    setNote('')
    try {
      publishBoard(pending.local)
      const result = await forceSaveArguments()
      clearPendingConflicts()
      setPending(null)
      setNote(
        result.ok
          ? 'This tab’s Arguments are now the database version.'
          : `Could not force save (${result.reason || 'failed'}). Your copy is still on this device.`
      )
      onClose?.()
    } catch (error) {
      setNote(error?.message || 'Force save failed.')
    } finally {
      setBusy(false)
    }
  }

  async function useOther() {
    if (busy || !pending.remote) return
    if (!canEdit) {
      setLoginOpen(true)
      return
    }
    const ok = window.confirm(
      'Discard this tab’s conflicting edits and keep the other version (database / other device / assistant)?'
    )
    if (!ok) return
    setBusy(true)
    setNote('')
    try {
      const remote = publishBoard(pending.remote)
      rememberArgumentsBase(remote)
      clearPendingConflicts()
      setPending(null)
      setNote('Kept the other version on this device.')
      onClose?.()
    } catch (error) {
      setNote(error?.message || 'Could not keep the other version.')
    } finally {
      setBusy(false)
    }
  }

  async function reloadDb() {
    if (busy) return
    setBusy(true)
    setNote('')
    try {
      const result = await reloadFromDatabase()
      clearPendingConflicts()
      setPending(null)
      setNote(
        result.ok
          ? 'Reloaded from the database. This device matches Postgres.'
          : 'Could not reach the database.'
      )
      onClose?.()
    } catch (error) {
      setNote(error?.message || 'Reload failed.')
    } finally {
      setBusy(false)
    }
  }

  function dismiss() {
    clearPendingConflicts()
    setPending(null)
    onClose?.()
  }

  return (
    <section className="args-conflict-review" aria-label="Conflicting Arguments changes">
      <div className="args-conflict-review-head">
        <div>
          <h2>Conflicting changes</h2>
          <p>
            Arguments changed somewhere else while you edited. Each card names what
            actually differs (wording vs formatting). Losing text is also still at the
            end of draft Scratch.
          </p>
        </div>
        <div className="args-conflict-review-actions">
          <button type="button" className="btn-ink" disabled={busy} onClick={applyFieldChoices}>
            Apply field choices
          </button>
          <button type="button" className="btn-soft" disabled={busy} onClick={useMine}>
            Keep mine (whole board)
          </button>
          <button type="button" className="btn-soft" disabled={busy} onClick={useOther}>
            Keep other (whole board)
          </button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={reloadDb}>
            Reload from database
          </button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={dismiss}>
            Dismiss
          </button>
        </div>
      </div>
      <ul className="args-conflict-list">
        {rows.map(({ conflict, label, localPreview, remotePreview, diff }) => {
          const pick = choices[conflict.path] || 'remote'
          return (
            <li key={conflict.path} className="args-conflict-card">
              <div className="args-conflict-card-label">{label}</div>
              <p className="args-conflict-diff-summary mono" role="status">
                {diff.summary}
              </p>
              {diff.kind === 'text' ? (
                <div className="args-conflict-diff-snips" aria-label="First wording difference">
                  <div>
                    <span className="args-conflict-snip-label">Yours near diff</span>
                    <pre className="args-conflict-snip">{diff.localSnippet || '(empty)'}</pre>
                  </div>
                  <div>
                    <span className="args-conflict-snip-label">Other near diff</span>
                    <pre className="args-conflict-snip">{diff.remoteSnippet || '(empty)'}</pre>
                  </div>
                </div>
              ) : null}
              <div className="args-conflict-cols">
                <div className={pick === 'local' ? 'args-conflict-col is-chosen' : 'args-conflict-col'}>
                  <div className="args-conflict-col-head">
                    <span>Yours</span>
                    <button
                      type="button"
                      className={pick === 'local' ? 'btn-ink' : 'btn-soft'}
                      onClick={() =>
                        setChoices((prev) => ({ ...prev, [conflict.path]: 'local' }))
                      }
                    >
                      Keep yours
                    </button>
                  </div>
                  <pre className="args-conflict-preview">{localPreview}</pre>
                </div>
                <div className={pick === 'remote' ? 'args-conflict-col is-chosen' : 'args-conflict-col'}>
                  <div className="args-conflict-col-head">
                    <span>Other</span>
                    <button
                      type="button"
                      className={pick === 'remote' ? 'btn-ink' : 'btn-soft'}
                      onClick={() =>
                        setChoices((prev) => ({ ...prev, [conflict.path]: 'remote' }))
                      }
                    >
                      Keep other
                    </button>
                  </div>
                  <pre className="args-conflict-preview">{remotePreview}</pre>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      {note ? <p className="workspace-link-note save-banner mono">{note}</p> : null}
    </section>
  )
}
