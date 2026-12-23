/**
 * Honest workspace save status for the banner.
 *
 * Never claim the database has the latest work while changes are still queued
 * or a sync request is in flight. Local cache writes are not the same as a
 * successful push.
 *
 * Arguments get an explicit line: heartbeats can return 200 while the Arguments
 * row on Postgres never moves, which is what hid the 2026-10-06 freeze.
 */

function rejectedMessage(rejected) {
  if (!Array.isArray(rejected) || !rejected.length) return ''
  const reasons = rejected.map((row) => row?.reason || '').filter(Boolean)
  if (reasons.some((r) => r.includes('agent_jackson') || r.includes('agent_claim'))) {
    return 'Server kept your existing Arguments board and rejected an agent/seed overwrite.'
  }
  if (reasons.some((r) => r.includes('seed'))) {
    return 'Server blocked seed outline text from overwriting your Arguments notes.'
  }
  if (reasons.some((r) => r.includes('stale_base') || r.includes('missing_base'))) {
    return 'Arguments changed somewhere else (another tab, device, or the assistant) while you edited. Review conflicting fields and choose which text to keep.'
  }
  return 'Server rejected part of your last Arguments sync. Check the board against another device.'
}

export function describeSyncStatus(sync) {
  if (!sync || sync.status === 'off') {
    return {
      tone: 'warn',
      text:
        'Database sync is off in this browser. Work may not survive clearing site data.',
    }
  }

  const offline =
    Boolean(sync.browserOffline) ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)

  if (offline || sync.bootedFromCache) {
    const pending = Number(sync.pending) || 0
    const pendingBit =
      pending > 0 || sync.pendingArguments
        ? ' Queued edits will upload when you are back online.'
        : ''
    return {
      tone: 'warn',
      text: (
        sync.error ||
        'Offline - saved on this device. Sync when Wi-Fi returns.'
      ).trim() + pendingBit,
    }
  }

  if (sync.status === 'error') {
    const err = String(sync.error || '')
    if (/log in/i.test(err)) {
      return {
        tone: 'warn',
        text: err,
      }
    }
    return {
      tone: 'warn',
      text: `Database unreachable (retrying). ${err}`.trim(),
    }
  }

  // Locked / logged-out: dirty rows stay queued on purpose. Do not pretend
  // we are uploading them.
  if (sync.lockEnabled && sync.canEdit === false) {
    const pending = Number(sync.pending) || 0
    return {
      tone: 'warn',
      text:
        pending > 0 || sync.pendingArguments
          ? 'Log in to save your changes to the workspace database. Work is still on this device.'
          : 'Viewing only. Log in to edit and save to the database.',
    }
  }

  const rejectedText = rejectedMessage(sync.rejected)
  if (rejectedText) {
    return {
      tone: 'warn',
      text: rejectedText,
    }
  }

  const pending = Number(sync.pending) || 0
  const pendingArguments = Boolean(sync.pendingArguments)
  if (pending > 0 || sync.status === 'syncing' || pendingArguments) {
    if (pendingArguments) {
      return {
        tone: 'warn',
        text:
          sync.status === 'syncing'
            ? 'Saving Arguments to the workspace database…'
            : 'Saving Arguments to the workspace database (retrying if needed). Do not trust Backup until this clears.',
      }
    }
    return {
      tone: 'warn',
      text:
        pending > 1
          ? `Saving ${pending} changes to the workspace database…`
          : 'Saving to the workspace database…',
    }
  }

  if (!sync.lastSyncedAt) {
    return {
      tone: 'warn',
      text: 'Not confirmed in the database yet. Waiting for first sync…',
    }
  }

  const argsAck = Number(sync.argumentsAckedAt) || 0
  if (argsAck) {
    return {
      tone: 'ok',
      text: `Synced to the workspace database at ${new Date(sync.lastSyncedAt).toLocaleTimeString()}. Arguments confirmed ${new Date(argsAck).toLocaleTimeString()}.`,
    }
  }

  return {
    tone: 'ok',
    text: `Synced to the workspace database at ${new Date(sync.lastSyncedAt).toLocaleTimeString()}.`,
  }
}
