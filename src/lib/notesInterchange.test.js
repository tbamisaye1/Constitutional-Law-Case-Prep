import { describe, expect, it } from 'vitest'
import { buildExportPayload, flattenPages, walkSections } from './notesInterchange'

const tree = [
  {
    id: 'grp1',
    kind: 'group',
    name: 'Issues',
    children: [
      { id: 'sec-a', kind: 'section', name: 'Issue 1' },
      { id: 'sec-b', kind: 'section', name: 'Rebuttal' },
    ],
  },
]

const pagesBySection = {
  'sec-a': [
    {
      id: 'pg1',
      title: 'Katz',
      html: '<h2>Search</h2><ul><li>One</li></ul>',
      children: [{ id: 'pg1a', title: 'Nested', html: '<p>child</p>' }],
    },
  ],
  'sec-b': [{ id: 'pg2', title: 'Carpenter', html: '<p>CSLI</p>' }],
}

describe('notesInterchange payload builders', () => {
  it('walks sections under groups', () => {
    expect(walkSections(tree).map((s) => s.id)).toEqual(['sec-a', 'sec-b'])
  })

  it('flattens nested pages', () => {
    expect(flattenPages(pagesBySection['sec-a']).map((p) => p.id)).toEqual(['pg1', 'pg1a'])
  })

  it('builds page / section / notebook payloads', () => {
    const nb = {
      tree,
      pagesBySection,
      sectionId: 'sec-a',
      sectionName: 'Issue 1',
      activePage: pagesBySection['sec-a'][0],
    }
    expect(buildExportPayload('page', nb)).toMatchObject({
      scope: 'page',
      title: 'Katz',
      page: { title: 'Katz' },
    })
    const section = buildExportPayload('section', nb)
    expect(section.pages).toHaveLength(2)
    expect(section.pages[1].title).toBe('Nested')
    const notebook = buildExportPayload('notebook', nb)
    expect(notebook.sections).toHaveLength(2)
    expect(notebook.sections[1].title).toBe('Rebuttal')
  })
})
