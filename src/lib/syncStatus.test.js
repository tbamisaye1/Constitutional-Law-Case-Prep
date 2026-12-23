import { describe, expect, it } from 'vitest'

import { describeSyncStatus } from './syncStatus'

describe('describeSyncStatus', () => {
  it('never claims database save while changes are still pending', () => {
    const status = describeSyncStatus({
      status: 'idle',
      pending: 3,
      lastSyncedAt: Date.now() - 60_000,
    })
    expect(status.tone).toBe('warn')
    expect(status.text.toLowerCase()).toContain('saving')
    expect(status.text.toLowerCase()).not.toContain('synced to the workspace database')
  })

  it('never claims database save while a sync request is in flight', () => {
    const status = describeSyncStatus({
      status: 'syncing',
      pending: 0,
      lastSyncedAt: Date.now() - 60_000,
    })
    expect(status.tone).toBe('warn')
    expect(status.text.toLowerCase()).toContain('saving')
  })

  it('warns before the first confirmed sync', () => {
    const status = describeSyncStatus({ status: 'idle', pending: 0, lastSyncedAt: null })
    expect(status.tone).toBe('warn')
    expect(status.text.toLowerCase()).toContain('not confirmed')
  })

  it('only says synced after a successful idle sync with no pending work', () => {
    const at = new Date('2026-10-06T12:15:00Z').getTime()
    const status = describeSyncStatus({ status: 'idle', pending: 0, lastSyncedAt: at })
    expect(status.tone).toBe('ok')
    expect(status.text.toLowerCase()).toContain('synced to the workspace database')
  })

  it('warns while Arguments are still dirty even if other pending is zero', () => {
    const status = describeSyncStatus({
      status: 'idle',
      pending: 0,
      pendingArguments: true,
      lastSyncedAt: Date.now() - 60_000,
    })
    expect(status.tone).toBe('warn')
    expect(status.text.toLowerCase()).toContain('saving arguments')
  })

  it('asks for login instead of pretending to upload when the editor lock is on', () => {
    const status = describeSyncStatus({
      status: 'idle',
      pending: 2,
      pendingArguments: true,
      lockEnabled: true,
      canEdit: false,
      lastSyncedAt: Date.now(),
    })
    expect(status.tone).toBe('warn')
    expect(status.text.toLowerCase()).toContain('log in to save')
  })

  it('names Arguments confirmation when the server ack is present', () => {
    const at = new Date('2026-10-06T12:15:00Z').getTime()
    const argsAt = new Date('2026-10-06T12:16:00Z').getTime()
    const status = describeSyncStatus({
      status: 'idle',
      pending: 0,
      lastSyncedAt: at,
      argumentsAckedAt: argsAt,
    })
    expect(status.tone).toBe('ok')
    expect(status.text.toLowerCase()).toContain('arguments confirmed')
  })

  it('warns when the server rejected an Arguments push', () => {
    const status = describeSyncStatus({
      status: 'idle',
      pending: 0,
      lastSyncedAt: Date.now(),
      rejected: [{ kind: 'arguments', reason: 'arguments_rejected_seed_content' }],
    })
    expect(status.tone).toBe('warn')
    expect(status.text.toLowerCase()).toContain('seed')
  })

  it('explains a stale-base reject as a merge with another writer', () => {
    const status = describeSyncStatus({
      status: 'idle',
      pending: 0,
      lastSyncedAt: Date.now(),
      rejected: [{ kind: 'arguments', reason: 'arguments_rejected_stale_base' }],
    })
    expect(status.tone).toBe('warn')
    expect(status.text.toLowerCase()).toContain('review conflicting')
  })

  it('keeps error and off states honest', () => {
    expect(describeSyncStatus({ status: 'off' }).tone).toBe('warn')
    expect(
      describeSyncStatus({ status: 'error', error: 'network down', pending: 0 }).text
    ).toContain('Database unreachable')
  })

  it('says offline when the browser has no network or booted from cache', () => {
    const offline = describeSyncStatus({
      status: 'error',
      browserOffline: true,
      pending: 2,
      pendingArguments: true,
      lastSyncedAt: Date.now(),
    })
    expect(offline.tone).toBe('warn')
    expect(offline.text.toLowerCase()).toContain('offline')
    expect(offline.text.toLowerCase()).toContain('queued')

    const fromCache = describeSyncStatus({
      status: 'error',
      bootedFromCache: true,
      error: 'Database unreachable - opening this device\'s last copy.',
      pending: 0,
    })
    expect(fromCache.text.toLowerCase()).toContain('last copy')
  })
})
