/**
 * Browser-side extension seam for read-only conversations owned by other
 * agents. A source supplies display rows and owns opening them; native Session
 * operations never see these IDs.
 */
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'

/** Opaque session identity within one external source, never a native SessionId. */
export type ExternalSessionId = string & { readonly __externalSessionId: 'ExternalSessionId' }

/** One conversation supplied by an external source. */
export interface ExternalSessionRow {
  readonly id: ExternalSessionId
  readonly title: string
  /** Canonical directory path of the Workspace that owns this row. */
  readonly workspacePath: string
  /** ISO-8601 latest activity, used for ordering. */
  readonly updatedAt?: string
}

/** Snapshot exposed by one external conversation source. */
export interface ExternalSessionSourceSnapshot {
  readonly state: 'loading' | 'ready' | 'error'
  readonly items: readonly ExternalSessionRow[]
  readonly error?: string
}

/** One browser plugin's read-only conversation source. */
export interface ExternalSessionSource {
  readonly id: string
  readonly label: string
  readonly snapshot: HostObservable<ExternalSessionSourceSnapshot>
  open(sessionId: ExternalSessionId): void | Promise<void>
}

/** A source plus the snapshot its registry publishes to the Workspace browser. */
export interface ExternalSessionSourceView extends ExternalSessionSourceSnapshot {
  readonly sourceId: string
  readonly label: string
}

/** External rows belonging to one registered Workspace, in source registration order. */
export interface ExternalSessionGroup {
  readonly sourceId: string
  readonly label: string
  readonly rows: readonly ExternalSessionRow[]
}

interface SourceEntry {
  readonly source: ExternalSessionSource
  readonly unsubscribe: () => void
}

/** Case fold Windows-style drive and UNC paths; keep POSIX paths exact. */
export function workspacePathKey(path: string): string {
  const slashed = path.replaceAll('\\', '/').replace(/\/+$/, '')
  return /^[A-Za-z]:\//.test(slashed) || slashed.startsWith('//') ? slashed.toLowerCase() : slashed
}

/**
 * Group a registry snapshot under the existing Workspaces. Rows with no
 * matching Workspace stay out of the tree; they are not silently reassigned.
 * @param views - published external-source snapshots.
 * @param workspaces - current Workspace registry rows.
 * @returns groups by Workspace ID, ordered by source registration, newest row first.
 */
export function groupExternalSessions(
  views: readonly ExternalSessionSourceView[],
  workspaces: readonly WorkspaceView[],
): ReadonlyMap<WorkspaceId, readonly ExternalSessionGroup[]> {
  const byPath = new Map(workspaces.map(workspace => [workspacePathKey(workspace.path), workspace.workspaceId]))
  const result = new Map<WorkspaceId, ExternalSessionGroup[]>()
  for (const view of views) {
    const grouped = new Map<WorkspaceId, ExternalSessionRow[]>()
    const seen = new Set<string>()
    for (const row of view.items) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      const workspaceId = byPath.get(workspacePathKey(row.workspacePath))
      if (workspaceId === undefined) continue
      const rows = grouped.get(workspaceId) ?? []
      rows.push(row)
      grouped.set(workspaceId, rows)
    }
    for (const [workspaceId, rows] of grouped) {
      rows.sort((left, right) => externalTimestamp(right.updatedAt) - externalTimestamp(left.updatedAt))
      const groups = result.get(workspaceId) ?? []
      groups.push({ sourceId: view.sourceId, label: view.label, rows })
      result.set(workspaceId, groups)
    }
  }
  return result
}

function externalTimestamp(value: string | undefined): number {
  const parsed = value === undefined ? Number.NaN : Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Owns the external source registrations and publishes one stable snapshot to
 * the Workspace browser. The source remains responsible for its data.
 */
export class ExternalSessionSourceRegistry {
  private readonly entries = new Map<string, SourceEntry>()
  private readonly store = createSnapshotStore<readonly ExternalSessionSourceView[]>([])
  /** Snapshot consumed by the Workspace browser. */
  readonly snapshot: HostObservable<readonly ExternalSessionSourceView[]> = this.store

  /**
   * Register a source for the calling plugin's lifetime.
   * @param source - provider-owned conversation source.
   * @returns an idempotent disposer that removes its rows.
   */
  register(source: ExternalSessionSource): () => void {
    if (source.id === '') throw new Error('external session source id must not be empty')
    if (this.entries.has(source.id)) throw new Error(`external session source already registered: ${source.id}`)
    const unsubscribe = source.snapshot.subscribe(() => { this.publish() })
    const entry: SourceEntry = { source, unsubscribe }
    this.entries.set(source.id, entry)
    this.publish()
    return () => {
      if (this.entries.get(source.id) !== entry) return
      this.entries.delete(source.id)
      unsubscribe()
      this.publish()
    }
  }

  /**
   * Ask the owning source to open one of its rows.
   * @param sourceId - registered source ID.
   * @param sessionId - source-local external session ID.
   */
  async open(sourceId: string, sessionId: ExternalSessionId): Promise<void> {
    const entry = this.entries.get(sourceId)
    if (entry === undefined) throw new Error(`external session source is not registered: ${sourceId}`)
    await entry.source.open(sessionId)
  }

  private publish(): void {
    this.store.set([...this.entries.values()].map(({ source }) => this.viewOf(source)))
  }

  private viewOf(source: ExternalSessionSource): ExternalSessionSourceView {
    try {
      const snapshot = source.snapshot.getSnapshot()
      return { ...snapshot, sourceId: source.id, label: source.label }
    } catch (error) {
      return {
        sourceId: source.id,
        label: source.label,
        state: 'error',
        items: [],
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }
}
