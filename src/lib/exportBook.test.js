import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BUNDLED_OPINIONS, dedupeFiles } from './exportBook'

describe('dedupeFiles', () => {
  it('prints a PDF attached to a case and to Articles once, under the case', () => {
    const { files, alias } = dedupeFiles([
      { id: 'article', caseId: 'corpus-articles', name: 'Milligan.pdf', size: 5 },
      { id: 'case', caseId: 'milligan', name: 'Milligan.pdf', size: 5 },
      { id: 'other', caseId: 'corpus-articles', name: 'CRS.pdf', size: 5 },
    ])
    expect(files.map((f) => f.id)).toEqual(['case', 'other'])
    expect(alias).toEqual({ article: 'case', case: 'case', other: 'other' })
  })

  it('never merges files whose size is unknown', () => {
    const { files } = dedupeFiles([
      { id: 'a', caseId: 'x', name: 'opinion.pdf' },
      { id: 'b', caseId: 'y', name: 'opinion.pdf' },
    ])
    expect(files).toHaveLength(2)
  })
})

it('ships a real PDF for every bundled opinion', () => {
  for (const name of Object.values(BUNDLED_OPINIONS)) {
    expect(readFileSync(`public/opinions/${name}.pdf`).subarray(0, 4).toString()).toBe('%PDF')
  }
})
