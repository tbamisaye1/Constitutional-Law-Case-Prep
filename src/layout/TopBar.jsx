import { useCallback, useState } from 'react'
import { BookDown, Lock, LogOut, PanelLeft, Search } from 'lucide-react'
import { ExportDialog } from '../components/ExportDialog'
import { useAuth } from '../auth/AuthContext'

/**
 * Sticky chrome. Icons from Lucide (https://github.com/lucide-icons/lucide).
 */
export function TopBar({ matterTitle, season, onSearchClick, onToggleRail, railOpen, workspaceReady }) {
  const { ready, lockEnabled, canEdit, setLoginOpen, logout } = useAuth()
  const [exportOpen, setExportOpen] = useState(false)
  const closeExport = useCallback(() => setExportOpen(false), [])

  return (
    <>
    <header className="topbar">
      <button
        type="button"
        className="icon-btn"
        aria-label={railOpen ? 'Hide sidebar' : 'Show sidebar'}
        aria-pressed={railOpen}
        onClick={onToggleRail}
      >
        <PanelLeft size={18} strokeWidth={1.75} />
      </button>
      <div className="brand">
        Case Prep
        <span>
          {' '}
          · {matterTitle}
          {season ? ` · ${season}` : ''}
        </span>
      </div>
      <button type="button" className="searchbtn mono" onClick={onSearchClick}>
        <Search size={14} strokeWidth={1.75} />
        <span className="search-lbl">Search</span>
        <kbd>⌘K</kbd>
      </button>
      {workspaceReady ? (
        <button
          type="button"
          className="btn-ghost topbar-auth"
          aria-label="Export for offline reading"
          title="Export for offline reading"
          onClick={() => setExportOpen(true)}
        >
          <BookDown size={14} strokeWidth={1.75} />
          <span className="export-lbl">Export</span>
        </button>
      ) : null}
      {ready && lockEnabled ? (
        canEdit ? (
          <button
            type="button"
            className="btn-ghost topbar-auth"
            title="Log out of editor mode on this browser"
            onClick={() => logout()}
          >
            <LogOut size={14} strokeWidth={1.75} />
            Log out
          </button>
        ) : (
          <button
            type="button"
            className="btn-ink topbar-auth"
            title="Log in to edit"
            onClick={() => setLoginOpen(true)}
          >
            <Lock size={14} strokeWidth={1.75} />
            Log in
          </button>
        )
      ) : null}
    </header>
    <ExportDialog open={exportOpen} onClose={closeExport} />
    </>
  )
}
