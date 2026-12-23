import { describe, expect, it } from 'vitest'
import { dedupeNotebookTreeIds, mergeNotebookSnapshots } from './notebookMerge'

describe('dedupeNotebookTreeIds', () => {
  it('drops a later empty section that reuses another section id', () => {
    const tree = [
      {
        id: 'grp-a',
        kind: 'group',
        name: 'Rebbuttal',
        children: [{ id: 'sec-shared', kind: 'section', name: 'Rebuuttal for Respondent' }],
      },
      {
        id: 'grp-b',
        kind: 'group',
        name: 'Arguments',
        children: [
          { id: 'sec-other', kind: 'section', name: 'Other Arguments' },
          { id: 'sec-shared', kind: 'section', name: 'Other Arguments' },
        ],
      },
    ]
    const pages = {
      'sec-shared': [{ id: 'pg-1', title: 'REbuttal', html: '<p>sole organ</p>' }],
      'sec-other': [{ id: 'pg-2', title: 'Argument structure', html: '<p>x</p>' }],
    }
    const next = dedupeNotebookTreeIds(tree, pages)
    const args = next.tree.find((n) => n.id === 'grp-b')
    expect(args.children.map((c) => c.id)).toEqual(['sec-other'])
    expect(next.pagesBySection['sec-shared'][0].title).toBe('REbuttal')
  })
})

describe('mergeNotebookSnapshots', () => {
  it('keeps a local-only section that still has pages when remote wiped it', () => {
    const remote = {
      tree: [
        {
          id: 'grp-bronner',
          name: 'Bronner 2026–27',
          kind: 'group',
          children: [{ id: 'sec-issue1', name: 'Issue 1 Notes', kind: 'section', color: '#3D5A80' }],
        },
      ],
      pagesBySection: { 'sec-issue1': [{ id: 'pg-1', title: 'A', html: '<p>x</p>' }] },
    }
    const local = {
      tree: [
        {
          id: 'grp-bronner',
          name: 'Bronner 2026–27',
          kind: 'group',
          children: [
            { id: 'sec-issue1', name: 'Issue 1 Notes', kind: 'section', color: '#3D5A80' },
            { id: 'sec-bg', name: 'Background info', kind: 'section', color: '#17565A' },
          ],
        },
      ],
      pagesBySection: {
        'sec-issue1': [{ id: 'pg-1', title: 'A', html: '<p>x</p>' }],
        'sec-bg': [{ id: 'pg-ndaa', title: 'NDAA', html: '<p>covered person</p>' }],
      },
    }

    const merged = mergeNotebookSnapshots(remote, local)
    const bronner = merged.tree.find((n) => n.id === 'grp-bronner')
    expect(bronner.children.map((c) => c.id)).toContain('sec-bg')
    expect(merged.pagesBySection['sec-bg'][0].html).toContain('covered person')
  })

  it('does not keep empty secondary-only stubs', () => {
    const remote = {
      tree: [{ id: 'sec-1', name: 'Keep', kind: 'section' }],
      pagesBySection: { 'sec-1': [] },
    }
    const local = {
      tree: [
        { id: 'sec-1', name: 'Keep', kind: 'section' },
        { id: 'sec-empty', name: 'New section', kind: 'section' },
      ],
      pagesBySection: { 'sec-1': [], 'sec-empty': [] },
    }
    const merged = mergeNotebookSnapshots(remote, local)
    expect(merged.tree.map((n) => n.id)).toEqual(['sec-1'])
    expect(merged.pagesBySection['sec-empty']).toBeUndefined()
  })
})
