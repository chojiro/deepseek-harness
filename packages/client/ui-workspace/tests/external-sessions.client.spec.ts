import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { describe, expect, it, vi } from 'vitest'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import {
  ExternalSessionSourceRegistry, groupExternalSessions, workspacePathKey,
  type ExternalSessionId, type ExternalSessionRow, type ExternalSessionSource, type ExternalSessionSourceSnapshot,
} from '../src/client/external-sessions.ts'

const externalId = (id: string): ExternalSessionId => id as ExternalSessionId
const row = (id: string, workspacePath: string, updatedAt?: string): ExternalSessionRow => ({
  id: externalId(id), title: id, workspacePath, ...(updatedAt === undefined ? {} : { updatedAt }),
})
const workspace = (id: string, path: string): WorkspaceView => ({
  workspaceId: id as WorkspaceId,
  path,
  title: id,
  sessionIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
})

function sourceFixture(id = 'agent:codex') {
  const store = createSnapshotStore<ExternalSessionSourceSnapshot>({ state: 'ready', items: [] })
  const open = vi.fn(async () => {})
  const source: ExternalSessionSource = { id, label: 'Codex', snapshot: store, open }
  return { source, store, open }
}

describe('external workspace session sources', () => {
  it('publishes registrations, source updates, and disposal', () => {
    const registry = new ExternalSessionSourceRegistry()
    const { source, store } = sourceFixture()
    const listener = vi.fn()
    const stop = registry.snapshot.subscribe(listener)

    const dispose = registry.register(source)
    expect(registry.snapshot.getSnapshot()).toMatchObject([{
      sourceId: source.id, label: 'Codex', state: 'ready', items: [],
    }])

    store.set({ state: 'ready', items: [row('one', '/projects/a', '2026-01-02T00:00:00Z')] })
    expect(registry.snapshot.getSnapshot()[0]?.items[0]?.id).toBe(externalId('one'))
    expect(listener).toHaveBeenCalled()

    dispose()
    dispose()
    expect(registry.snapshot.getSnapshot()).toEqual([])
    expect(() => registry.register(source)).not.toThrow()
    stop()
  })

  it('rejects a duplicate source id until its owner disposes it', () => {
    const registry = new ExternalSessionSourceRegistry()
    const first = sourceFixture()
    registry.register(first.source)
    expect(() => registry.register(sourceFixture().source)).toThrow(/already registered/)
  })

  it('routes open to its own source by namespaced identity', async () => {
    const registry = new ExternalSessionSourceRegistry()
    const { source, open } = sourceFixture()
    registry.register(source)
    await registry.open(source.id, externalId('one'))
    expect(open).toHaveBeenCalledWith(externalId('one'))
    await expect(registry.open('missing', externalId('one'))).rejects.toThrow(/not registered/)
  })

  it('keeps the last readable state when a source snapshot throws', () => {
    const registry = new ExternalSessionSourceRegistry()
    const snapshot = { state: 'loading' as const, items: [], getSnapshot: () => { throw new Error('unavailable') } }
    registry.register({
      id: 'broken', label: 'Broken',
      snapshot: { ...snapshot, subscribe: () => () => {} },
      open: vi.fn(),
    })
    expect(registry.snapshot.getSnapshot()).toEqual([{
      sourceId: 'broken', label: 'Broken', state: 'error', items: [], error: 'unavailable',
    }])
  })

  it('groups rows by canonical workspace path and keeps unmatched rows out of the tree', () => {
    const workspaces = [workspace('alpha', 'C:\\Projects\\Alpha'), workspace('beta', '/projects/beta')]
    const views = [
      {
        sourceId: 'codex', label: 'Codex', state: 'ready' as const,
        items: [
          row('old', 'c:/projects/alpha/', '2026-01-01T00:00:00Z'),
          row('new', 'C:\\Projects\\Alpha', '2026-01-02T00:00:00Z'),
          row('missing-date', 'C:\\Projects\\Alpha'),
          row('unmatched', 'C:\\Projects\\Other', '2026-01-03T00:00:00Z'),
          row('new', 'C:\\Projects\\Alpha', '2026-01-04T00:00:00Z'),
          row('posix', '/projects/beta', '2026-01-01T00:00:00Z'),
        ],
      },
      { sourceId: 'other', label: 'Other', state: 'ready' as const, items: [row('two', '/projects/beta')] },
    ]

    const grouped = groupExternalSessions(views, workspaces)
    expect(grouped.get('alpha' as WorkspaceId)?.[0]?.rows.map(item => item.id)).toEqual([
      'new', 'old', 'missing-date',
    ])
    expect(grouped.get('beta' as WorkspaceId)?.map(group => group.sourceId)).toEqual(['codex', 'other'])
    expect([...grouped.values()].flat().flatMap(group => group.rows).some(item => item.id === externalId('unmatched'))).toBe(false)
    expect(workspacePathKey('/Projects/Alpha/')).toBe('/Projects/Alpha')
    expect(workspacePathKey('C:\\Projects\\Alpha\\')).toBe('c:/projects/alpha')
  })
})
