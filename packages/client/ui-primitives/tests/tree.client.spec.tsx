// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { TreeItem, TreeView } from '../src/client/Tree.tsx'

afterEach(cleanup)

function MockTree({ onActivate = vi.fn() }: { onActivate?: (key: string) => void }) {
  const [expanded, setExpanded] = useState(true)
  return (
    <TreeView label="Workspaces" defaultActiveKey="session:one">
      <TreeItem
        itemKey="workspace:alpha"
        label="alpha"
        expanded={expanded}
        onToggle={() => { setExpanded(value => !value) }}
        actions={<><button type="button">Rename workspace</button><button type="button">New session</button></>}
      >
        <TreeItem
          itemKey="session:one"
          label="one"
          actions={<><button type="button">Archive session</button><button type="button">Pin session</button></>}
          onActivate={() => { onActivate('session:one') }}
        />
        <TreeItem
          itemKey="session:two"
          label="two"
          actions={<button type="button">Archive session</button>}
          onActivate={() => { onActivate('session:two') }}
        />
      </TreeItem>
      <TreeItem itemKey="workspace:beta" label="beta" actions={<button type="button">Rename workspace</button>} />
      <TreeItem itemKey="session:disabled" label="disabled" disabled />
    </TreeView>
  )
}

describe('TreeView and TreeItem', () => {
  it('keeps labels, actions, and owned child groups structurally separate', () => {
    render(<MockTree />)
    const tree = screen.getByRole('tree', { name: 'Workspaces' })
    const workspace = screen.getByRole('treeitem', { name: 'alpha' })
    const one = screen.getByRole('treeitem', { name: 'one' })
    const group = workspace.querySelector<HTMLElement>(':scope > [role="group"]')

    expect(Array.from(workspace.querySelectorAll<HTMLElement>('button, [role="button"]'))
      .every(control => control.closest('[role="group"]') !== null)).toBe(true)
    expect(within(one).queryByRole('button')).toBeNull()
    expect(within(workspace).getByRole('treeitem', { name: 'one' })).toBe(one)
    expect(group?.contains(one)).toBe(true)
    expect(group?.getAttribute('role')).toBe('group')
    expect(within(tree).getAllByRole('button', { name: 'Rename workspace' }).length).toBeGreaterThan(0)
    expect(within(tree).getAllByRole('button', { name: 'Archive session' }).length).toBeGreaterThan(0)
  })

  it('keeps one roving tab stop and supports the tree navigation keys', () => {
    const onActivate = vi.fn()
    render(<MockTree onActivate={onActivate} />)
    const workspace = screen.getByRole('treeitem', { name: 'alpha' })
    const one = screen.getByRole('treeitem', { name: 'one' })
    const two = screen.getByRole('treeitem', { name: 'two' })
    const beta = screen.getByRole('treeitem', { name: 'beta' })

    expect(screen.getAllByRole('treeitem').filter(item => item.tabIndex === 0)).toEqual([one])
    one.focus()
    fireEvent.keyDown(one, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(two)
    fireEvent.keyDown(two, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(beta)
    fireEvent.keyDown(beta, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(workspace)
    fireEvent.keyDown(workspace, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(one)
    fireEvent.keyDown(one, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(workspace)
    fireEvent.keyDown(workspace, { key: 'End' })
    expect(document.activeElement).toBe(beta)
    fireEvent.keyDown(beta, { key: 'Home' })
    expect(document.activeElement).toBe(workspace)
    fireEvent.keyDown(workspace, { key: 'Enter' })
    expect(workspace.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('treeitem', { name: 'one' })).toBeNull()
    expect(document.activeElement).toBe(workspace)
    fireEvent.keyDown(workspace, { key: 'ArrowRight' })
    expect(workspace.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(screen.getByRole('treeitem', { name: 'one' }), { key: 'Enter' })
    expect(onActivate).toHaveBeenCalledWith('session:one')
  })

  it('keeps the tab stop on a directly focused child instead of its parent', () => {
    render(<MockTree />)
    const workspace = screen.getByRole('treeitem', { name: 'alpha' })
    const one = screen.getByRole('treeitem', { name: 'one' })
    expect(one.tabIndex).toBe(0)
    fireEvent.focusIn(one)
    expect(one.tabIndex).toBe(0)
    expect(workspace.tabIndex).toBe(-1)
  })

  it('does not run a parent key handler for a child key event', () => {
    const parentKeyDown = vi.fn()
    render(
      <TreeView label="Ownership">
        <TreeItem
          itemKey="parent"
          label="parent"
          expanded
          itemAttributes={{ onKeyDown: parentKeyDown }}
        >
          <TreeItem itemKey="child" label="child" />
        </TreeItem>
      </TreeView>,
    )
    const parent = screen.getByRole('treeitem', { name: 'parent' })
    const child = screen.getByRole('treeitem', { name: 'child' })
    fireEvent.keyDown(child, { key: 'F10', shiftKey: true })
    expect(parentKeyDown).not.toHaveBeenCalled()
    fireEvent.keyDown(parent, { key: 'F10', shiftKey: true })
    expect(parentKeyDown).toHaveBeenCalledOnce()
  })

  it('only exposes aria-selected on the selected item', () => {
    render(
      <TreeView label="Selection">
        <TreeItem itemKey="one" label="one" selected={false} />
        <TreeItem itemKey="two" label="two" selected />
        <TreeItem itemKey="three" label="three" />
      </TreeView>,
    )
    expect(screen.getByRole('treeitem', { name: 'one' }).hasAttribute('aria-selected')).toBe(false)
    expect(screen.getByRole('treeitem', { name: 'two' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('treeitem', { name: 'three' }).hasAttribute('aria-selected')).toBe(false)
  })

  it('moves selection with the focused selectable item', () => {
    const onActiveKeyChange = vi.fn()
    const children = (
      <>
        <TreeItem itemKey="one" label="one" selectable />
        <TreeItem itemKey="two" label="two" selectable />
        <TreeItem itemKey="three" label="three" selectable />
      </>
    )
    const view = render(<TreeView label="Selection" onActiveKeyChange={onActiveKeyChange}>{children}</TreeView>)
    const one = screen.getByRole('treeitem', { name: 'one' })
    const two = screen.getByRole('treeitem', { name: 'two' })
    expect(one.getAttribute('aria-selected')).toBe('true')
    expect(onActiveKeyChange).toHaveBeenLastCalledWith('one')
    fireEvent.keyDown(one, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(two)
    expect(two.getAttribute('aria-selected')).toBe('true')
    expect(one.hasAttribute('aria-selected')).toBe(false)
    expect(onActiveKeyChange).toHaveBeenLastCalledWith('two')

    view.rerender(
      <TreeView label="Selection" defaultActiveKey="three" onActiveKeyChange={onActiveKeyChange}>{children}</TreeView>,
    )
    const three = screen.getByRole('treeitem', { name: 'three' })
    expect(three.getAttribute('aria-selected')).toBe('true')
    expect(two.hasAttribute('aria-selected')).toBe(false)
    expect(onActiveKeyChange).toHaveBeenLastCalledWith('three')
  })

  it('keeps actions and descendant rows from activating their parent row', () => {
    const onActivate = vi.fn()
    render(<MockTree onActivate={onActivate} />)
    const workspace = screen.getByRole('treeitem', { name: 'alpha' })
    fireEvent.click(workspace)
    expect(workspace.getAttribute('aria-expanded')).toBe('false')
    const rename = screen.getAllByRole('button', { name: 'Rename workspace' })[0]!
    fireEvent.click(rename)
    expect(workspace.getAttribute('aria-expanded')).toBe('false')
    rename.focus()
    fireEvent.keyDown(rename, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rename)
    fireEvent.click(workspace)
    fireEvent.click(screen.getByRole('treeitem', { name: 'one' }))
    expect(onActivate).toHaveBeenCalledOnce()
    expect(workspace.getAttribute('aria-expanded')).toBe('true')
  })

  it('falls back to a visible tree item when the active item disappears', () => {
    render(<MockTree />)
    const workspace = screen.getByRole('treeitem', { name: 'alpha' })
    const one = screen.getByRole('treeitem', { name: 'one' })
    one.focus()
    fireEvent.keyDown(one, { key: 'ArrowLeft' })
    fireEvent.keyDown(workspace, { key: 'Enter' })
    expect(screen.queryByRole('treeitem', { name: 'one' })).toBeNull()
    expect(workspace.tabIndex).toBe(0)
    expect(screen.getAllByRole('treeitem').filter(item => item.tabIndex === 0)).toEqual([workspace])
  })

  it('emits explicit flat-tree level and set metadata', () => {
    render(
      <TreeView label="Flat">
        <TreeItem itemKey="first" label="first" level={2} posInSet={1} setSize={2} />
        <TreeItem itemKey="second" label="second" level={2} posInSet={2} setSize={2} />
      </TreeView>,
    )
    const first = screen.getByRole('treeitem', { name: 'first' })
    expect(first.getAttribute('aria-level')).toBe('2')
    expect(first.getAttribute('aria-posinset')).toBe('1')
    expect(first.getAttribute('aria-setsize')).toBe('2')
  })

  it('skips inert rows during navigation and leaves local actions to their owner', () => {
    const onActivate = vi.fn()
    const local = vi.fn()
    render(
      <TreeView label="Navigation">
        <TreeItem itemKey="a" label="a" onActivate={onActivate} />
        <div aria-hidden="true">
          <TreeItem itemKey="hidden" label="hidden" onActivate={onActivate} />
        </div>
        <TreeItem
          itemKey="b"
          onActivate={onActivate}
          label={<><span data-tree-local-action="" onClick={local}>local</span>b</>}
        />
      </TreeView>,
    )
    const items = screen.getAllByRole('treeitem', { hidden: true })
    const first = items.find(item => item.dataset.treeKey === 'a')!
    const target = items.find(item => item.dataset.treeKey === 'b')!
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(target)
    fireEvent.click(within(target).getByText('local'))
    expect(local).toHaveBeenCalledOnce()
    expect(onActivate).not.toHaveBeenCalled()
  })
})
