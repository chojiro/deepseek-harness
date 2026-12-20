// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useTreeNavigation, type TreeRowDescriptor } from '../src/client/rows/tree-navigation.ts'

afterEach(cleanup)

const rows: readonly TreeRowDescriptor[] = [
  { key: 'workspace:alpha', level: 1, expandable: true, expanded: true },
  { key: 'session:one', parentKey: 'workspace:alpha', level: 2 },
  { key: 'session:two', parentKey: 'workspace:alpha', level: 2 },
]

function Harness({ onToggle }: { onToggle: (key: string, expanded: boolean) => void }) {
  const tree = useTreeNavigation({ items: rows, fallbackKey: 'session:one', onToggle })
  return (
    <div role="tree" aria-label="Workspaces">
      <div role="treeitem" data-row-key="workspace:alpha" aria-level={1} {...tree.itemProps('workspace:alpha')}>
        alpha
        <button type="button">action</button>
      </div>
      <div role="treeitem" data-row-key="session:one" aria-level={2} {...tree.itemProps('session:one')}>one</div>
      <div role="treeitem" data-row-key="session:two" aria-level={2} {...tree.itemProps('session:two')}>two</div>
    </div>
  )
}

describe('useTreeNavigation', () => {
  it('keeps one roving tab stop and moves through visible rows with the tree keys', () => {
    render(<Harness onToggle={vi.fn()} />)
    const [workspace, one, two] = screen.getAllByRole('treeitem')
    expect([workspace, one, two].map(row => row?.tabIndex)).toEqual([-1, 0, -1])

    one!.focus()
    fireEvent.keyDown(one!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(two)
    fireEvent.keyDown(two!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(workspace)
    fireEvent.keyDown(workspace!, { key: 'End' })
    expect(document.activeElement).toBe(two)
    fireEvent.keyDown(two!, { key: 'Home' })
    expect(document.activeElement).toBe(workspace)
    fireEvent.keyDown(workspace!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(one)
    fireEvent.keyDown(one!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(workspace)

    expect([workspace, one, two].filter(row => row?.tabIndex === 0)).toHaveLength(1)
  })

  it('uses Right and Left for disclosure and parent movement, and Enter/Space for workspace toggle', () => {
    const onToggle = vi.fn()
    render(<Harness onToggle={onToggle} />)
    const [workspace, one, two] = screen.getAllByRole('treeitem')

    workspace!.focus()
    fireEvent.keyDown(workspace!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(one)
    fireEvent.keyDown(one!, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(workspace)
    fireEvent.keyDown(workspace!, { key: 'ArrowLeft' })
    expect(onToggle).toHaveBeenLastCalledWith('workspace:alpha', false)
    fireEvent.keyDown(workspace!, { key: 'Enter' })
    expect(onToggle).toHaveBeenLastCalledWith('workspace:alpha', false)
    fireEvent.keyDown(workspace!, { key: ' ' })
    expect(onToggle).toHaveBeenLastCalledWith('workspace:alpha', false)

    // A nested control owns its keys; the tree must not move focus or toggle from it.
    const action = screen.getByRole('button', { name: 'action' })
    action.focus()
    fireEvent.keyDown(action, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(action)
    expect(onToggle).toHaveBeenCalledTimes(3)
    expect(two).toBeTruthy()
  })
})
