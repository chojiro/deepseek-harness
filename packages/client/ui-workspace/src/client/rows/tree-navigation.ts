/** Roving keyboard focus for the Workspace browser's trees. */
import { useCallback, useState } from 'react'
import type { FocusEventHandler, KeyboardEvent } from 'react'

/** One visible tree item in display order. */
export interface TreeRowDescriptor {
  /** Stable key matching the rendered row's `data-row-key`. */
  readonly key: string
  /** Enclosing workspace key, absent for a top-level row. */
  readonly parentKey?: string
  /** Tree depth, starting at one. */
  readonly level: number
  /** Whether the row opens or closes a workspace group. */
  readonly expandable?: boolean
  /** Current workspace expansion state. */
  readonly expanded?: boolean
}

/** Props a row spreads onto its focusable `treeitem` element. */
export interface TreeItemProps {
  readonly tabIndex: number
  readonly onFocus: FocusEventHandler<HTMLElement>
  readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
}

interface TreeNavigationOptions {
  /** Visible rows in render order. */
  readonly items: readonly TreeRowDescriptor[]
  /** Preferred tab stop when no row has received focus, such as the selected session. */
  readonly fallbackKey?: string | undefined
  /** Toggle one expandable workspace row. */
  readonly onToggle?: ((key: string, expanded: boolean) => void) | undefined
}

/**
 * Track one roving tab stop and implement the ARIA tree keyboard model.
 * @param options - visible rows, initial tab stop, and workspace toggle action.
 * @returns per-row focus and keyboard props.
 */
export function useTreeNavigation({
  items, fallbackKey, onToggle,
}: TreeNavigationOptions): { readonly itemProps: (key: string) => TreeItemProps } {
  const [activeKey, setActiveKey] = useState<string>()
  const keys = items.map(item => item.key)
  const tabStopKey = activeKey !== undefined && keys.includes(activeKey)
    ? activeKey
    : fallbackKey !== undefined && keys.includes(fallbackKey)
      ? fallbackKey
      : keys[0]

  const focusKey = useCallback((current: HTMLElement, key: string): void => {
    const root = current.closest('[role="tree"]')
    if (root === null) return
    const target = Array.from(root.querySelectorAll<HTMLElement>('[role="treeitem"]'))
      .find(row => row.dataset.rowKey === key)
    target?.focus()
    setActiveKey(key)
  }, [])

  const handleKey = useCallback((key: string, event: KeyboardEvent<HTMLElement>): void => {
    if (event.target !== event.currentTarget
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const index = items.findIndex(item => item.key === key)
    if (index === -1) return
    const item = items[index] as TreeRowDescriptor
    const focusAt = (next: number): void => {
      const target = items[next]
      if (target !== undefined) {
        event.preventDefault()
        focusKey(event.currentTarget, target.key)
      }
    }
    switch (event.key) {
      case 'ArrowDown':
        focusAt((index + 1) % items.length)
        return
      case 'ArrowUp':
        focusAt((index + items.length - 1) % items.length)
        return
      case 'Home':
        focusAt(0)
        return
      case 'End':
        focusAt(items.length - 1)
        return
      case 'ArrowRight': {
        if (item.expandable === true && item.expanded !== true) {
          event.preventDefault()
          onToggle?.(key, true)
        } else if (item.expandable === true && item.expanded === true) {
          const firstChild = items[index + 1]
          if (firstChild?.parentKey === key) focusAt(index + 1)
        }
        return
      }
      case 'ArrowLeft':
        if (item.expandable === true && item.expanded === true) {
          event.preventDefault()
          onToggle?.(key, false)
        } else if (item.parentKey !== undefined) {
          focusKey(event.currentTarget, item.parentKey)
          event.preventDefault()
        }
        return
      case 'Enter':
      case ' ':
        if (item.expandable === true) {
          event.preventDefault()
          onToggle?.(key, item.expanded !== true)
        }
        return
      default:
        return
    }
  }, [focusKey, items, onToggle])

  return {
    itemProps: key => ({
      tabIndex: key === tabStopKey ? 0 : -1,
      onFocus: () => { setActiveKey(key) },
      onKeyDown: (event) => { handleKey(key, event) },
    }),
  }
}
