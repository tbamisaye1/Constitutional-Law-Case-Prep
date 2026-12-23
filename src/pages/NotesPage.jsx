import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
} from 'lucide-react'
import { NoteEditor } from '../components/NoteEditor'
import { NotesInterchangeMenu } from '../components/notebook/NotesInterchangeMenu'
import { SectionTree } from '../components/notebook/SectionTree'
import { PageList } from '../components/notebook/PageList'
import { SyncBanner } from '../components/SyncBanner'
import { useNotebook } from '../hooks/useNotebook'
import { findPage } from '../lib/pageTree'

const EXPAND_KEY = 'case-prep-notes-expanded'
const SECTIONS_KEY = 'case-prep-notes-show-sections'
const PAGES_KEY = 'case-prep-notes-show-pages'

function readFlag(key, fallback = true) {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return fallback
    return raw === '1'
  } catch {
    return fallback
  }
}

function writeFlag(key, value) {
  try {
    localStorage.setItem(key, value ? '1' : '0')
  } catch {
    /* ignore */
  }
}

/**
 * Three-pane OneNote layout:
 *   section groups/sections (react-arborist) | page list | TipTap canvas
 *
 * Expand hides Sections + Pages so the editor can use the full width.
 * Sections / Pages can also be hidden independently. Esc exits expand.
 *
 * Deep link: /notes?section=sec-articles&page=pg-article-…
 */
export function NotesPage() {
  const nb = useNotebook()
  const [params] = useSearchParams()
  const [expanded, setExpanded] = useState(() => readFlag(EXPAND_KEY, false))
  const [showSections, setShowSections] = useState(() => readFlag(SECTIONS_KEY, true))
  const [showPages, setShowPages] = useState(() => readFlag(PAGES_KEY, true))
  const sectionName = findSectionName(nb.tree, nb.sectionId)

  useEffect(() => {
    const section = params.get('section')
    const page = params.get('page')
    if (!section) return
    if (!sectionExists(nb.tree, section)) return
    if (nb.sectionId !== section) nb.selectSection(section)
    const list = nb.pagesBySection?.[section] || []
    if (page && findPage(list, page)) nb.selectPage(page)
    // Only react to URL changes; notebook selection APIs are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  useEffect(() => {
    writeFlag(EXPAND_KEY, expanded)
  }, [expanded])

  useEffect(() => {
    writeFlag(SECTIONS_KEY, showSections)
  }, [showSections])

  useEffect(() => {
    writeFlag(PAGES_KEY, showPages)
  }, [showPages])

  useEffect(() => {
    if (!expanded) return undefined
    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setExpanded(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  const shellClass = [
    'onenote-shell',
    expanded ? 'is-expanded' : '',
    !expanded && !showSections ? 'hide-sections' : '',
    !expanded && !showPages ? 'hide-pages' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <section className={expanded ? 'workspace notes-onenote is-expanded' : 'workspace notes-onenote'}>
      {!expanded ? <SyncBanner compact /> : null}

      <div className={shellClass}>
        {!expanded && showSections ? (
          <SectionTree
            tree={nb.tree}
            setTree={nb.setTree}
            selectedSectionId={nb.sectionId}
            onSelectSection={nb.selectSection}
            onAddGroup={nb.addSectionGroup}
            onAddSection={nb.addSection}
            onRenameNode={nb.renameTreeNode}
            onDeleteNodes={nb.deleteTreeNodes}
          />
        ) : null}

        {!expanded && showPages ? (
          <PageList
            pages={nb.pages}
            activePageId={nb.pageId}
            onSelectPage={nb.selectPage}
            onAddPage={nb.addPage}
            onAddSubpage={nb.addSubpage}
            onPromotePage={nb.promotePageToMain}
            onDeletePage={nb.deletePage}
            onMovePages={nb.reorderPages}
            sectionName={sectionName}
          />
        ) : null}

        <div className="onenote-canvas">
          {nb.activePage ? (
            <>
              <div className="notes-canvas-head">
                <input
                  className="notes-title-input"
                  value={nb.activePage.title}
                  onChange={(e) => nb.renamePage(e.target.value)}
                  aria-label="Page title"
                />
                <div className="notes-canvas-actions">
                  {!expanded ? (
                    <>
                      <button
                        type="button"
                        className="btn-soft notes-add-subpage"
                        onClick={() => nb.addSubpage(nb.pageId)}
                        title="Add a subpage under this page"
                      >
                        <span aria-hidden>↳</span> Add subpage
                      </button>
                      <NotesInterchangeMenu nb={nb} sectionName={sectionName} />
                      <button
                        type="button"
                        className="btn-soft"
                        onClick={() => setShowSections((v) => !v)}
                        aria-label={showSections ? 'Hide sections' : 'Show sections'}
                        title={showSections ? 'Hide sections sidebar' : 'Show sections sidebar'}
                      >
                        {showSections ? <PanelLeftClose size={15} /> : <PanelLeft size={15} />}
                        Sections
                      </button>
                      <button
                        type="button"
                        className="btn-soft"
                        onClick={() => setShowPages((v) => !v)}
                        aria-label={showPages ? 'Hide pages' : 'Show pages'}
                        title={showPages ? 'Hide pages list' : 'Show pages list'}
                      >
                        {showPages ? <PanelRightClose size={15} /> : <PanelRight size={15} />}
                        Pages
                      </button>
                    </>
                  ) : (
                    <>
                      <NotesInterchangeMenu nb={nb} sectionName={sectionName} />
                      <span className="mono notes-expand-hint">{sectionName}</span>
                    </>
                  )}
                  <button
                    type="button"
                    className={expanded ? 'btn-ink notes-expand-exit' : 'btn-soft'}
                    onClick={() => setExpanded((v) => !v)}
                    aria-label={expanded ? 'Exit expanded notes' : 'Expand notes page'}
                    title={
                      expanded
                        ? 'Exit expanded view (Esc) · show side panes again'
                        : 'Focus writing · hide Sections and Pages'
                    }
                  >
                    {expanded ? (
                      <>
                        <Minimize2 size={15} /> Exit
                      </>
                    ) : (
                      <>
                        <Maximize2 size={15} /> Expand
                      </>
                    )}
                  </button>
                </div>
              </div>
              <NoteEditor
                key={nb.activePage.id}
                html={nb.activePage.html}
                onChange={nb.updatePageHtml}
              />
            </>
          ) : (
            <div className="placeholder-box">
              Select a section, then add a page. Hover a section to rename or delete it
              (or double-click / F2 to rename, Backspace to delete).
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

function findSectionName(tree, id) {
  for (const n of tree || []) {
    if (n.id === id) return n.name
    if (n.children?.length) {
      const hit = findSectionName(n.children, id)
      if (hit !== 'Pages') return hit
    }
  }
  return 'Pages'
}

function sectionExists(tree, id) {
  for (const n of tree || []) {
    if (n.id === id) return true
    if (n.children?.length && sectionExists(n.children, id)) return true
  }
  return false
}
