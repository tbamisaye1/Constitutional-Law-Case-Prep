import { useCaseLibrary } from '../hooks/useCaseLibrary'
import { hasUsableLocalWorkspaceCache } from '../lib/offlineCache'

/**
 * Shown once per page load until the first Postgres pull finishes and prep
 * docs are written into the local cache. After that, editors mount on the
 * hydrated cache; background sync does not bring this screen back.
 *
 * If the pull fails and this browser has no usable cache, stay here with Retry.
 * (When a cache exists, bootstrap opens the editors offline instead.)
 */
export function WorkspaceBootScreen() {
  const { sync, retryWorkspaceBootstrap } = useCaseLibrary()
  const failed = sync.status === 'error'
  const hasCache = hasUsableLocalWorkspaceCache()

  return (
    <div className="workspace-boot" role="status" aria-live="polite">
      <div className="workspace-boot-card">
        <p className="workspace-boot-kicker mono">Bronner workspace</p>
        <h1 className="workspace-boot-title">
          {failed ? 'Could not reach the database' : 'Loading your prep'}
        </h1>
        <p className="workspace-boot-copy">
          {failed
            ? hasCache
              ? 'Still trying to open from this iPad\'s saved copy. If this stays up, tap Retry once you have Wi-Fi.'
              : 'This device has no saved Arguments / Notes / Cards yet. Connect to Wi-Fi once so Case Prep can download your workspace, then it will work offline on flights.'
            : 'Pulling Arguments, Notes, and the library from the workspace database. Local cache is used after this, not before.'}
        </p>
        {failed && sync.error ? (
          <p className="workspace-boot-error mono">{sync.error}</p>
        ) : null}
        <div className="workspace-boot-actions">
          {failed ? (
            <button type="button" className="btn-ink" onClick={() => void retryWorkspaceBootstrap()}>
              Retry
            </button>
          ) : (
            <span className="workspace-boot-pulse" aria-hidden="true" />
          )}
        </div>
      </div>
    </div>
  )
}
