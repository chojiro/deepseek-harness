/** Shared structural and keyboard semantics for tree views. */
import {
  createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState,
} from 'react'
import type { HTMLAttributes, KeyboardEvent, MouseEvent, ReactNode, Ref } from 'react'
import clsx from 'clsx'
import css from './Tree.module.css'

/** How long typed characters combine into one label prefix. */
const TYPEAHEAD_RESET_MS = 600

interface TreeViewContextValue {
  readonly activeKey: string | undefined
  readonly setActiveKey: (key: string) => void
  readonly focusKey: (key: string) => void
  readonly focusParent: (key: string) => void
  readonly focusRelative: (currentKey: string, delta: number | 'first' | 'last') => void
  readonly focusFirstChild: (parentKey: string) => void
  readonly typeahead: (currentKey: string, character: string) => void
  readonly resetTypeahead: () => void
}

interface TreeItemPlacement {
  readonly parentKey?: string
  readonly level: number
}

type TreeAttributes = HTMLAttributes<HTMLDivElement> & {
  readonly [key: `data-${string}`]: string | undefined
}

const TreeViewContext = createContext<TreeViewContextValue | null>(null)
const TreeItemPlacementContext = createContext<TreeItemPlacement>({ level: 1 })

function treeItems(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[role="treeitem"]:not([aria-disabled="true"])'))
    .filter(item => item.closest('[aria-hidden="true"], [inert], [hidden]') === null)
}

/** Lowercased visible label text used for prefix matching. */
function treeItemLabel(item: HTMLElement): string {
  const label = item.querySelector<HTMLElement>('[data-tree-label]')?.textContent
  return label === undefined ? '' : label.trim().toLowerCase()
}

/** Props for the tree container. */
export interface TreeViewProps {
  readonly label: string
  readonly children: ReactNode
  readonly className?: string | undefined
  /** Preferred item initially, when this value changes, or after the active item disappears. */
  readonly defaultActiveKey?: string | undefined
  /** Called when the tree's active (roving-focus) item changes. */
  readonly onActiveKeyChange?: ((key: string) => void) | undefined
}

/**
 * Render a tree and own its roving focus and arrow-key navigation.
 * @param props - accessible name, children, and optional initial tree item.
 * @returns the tree element.
 */
export function TreeView({
  label, children, className, defaultActiveKey, onActiveKeyChange,
}: TreeViewProps): ReactNode {
  const rootRef = useRef<HTMLDivElement>(null)
  const [activeKey, setActiveKeyState] = useState<string>()
  const typeaheadSearch = useRef<{ query: string; at: number } | undefined>(undefined)
  const setActiveKey = useCallback((key: string): void => {
    setActiveKeyState(key)
    onActiveKeyChange?.(key)
  }, [onActiveKeyChange])
  const resetTypeahead = useCallback((): void => { typeaheadSearch.current = undefined }, [])

  const focusKey = useCallback((key: string): void => {
    const root = rootRef.current
    if (root === null) return
    treeItems(root).find(item => item.dataset.treeKey === key)?.focus()
    setActiveKey(key)
  }, [setActiveKey])

  const focusRelative = useCallback((currentKey: string, delta: number | 'first' | 'last'): void => {
    const root = rootRef.current
    if (root === null) return
    const items = treeItems(root)
    if (items.length === 0) return
    const index = items.findIndex(item => item.dataset.treeKey === currentKey)
    const next = delta === 'first' ? 0
      : delta === 'last' ? items.length - 1
        : (Math.max(index, 0) + (index < 0 ? 0 : delta) + items.length) % items.length
    const target = items[next]
    if (target === undefined) return
    target.focus()
    if (target.dataset.treeKey !== undefined) setActiveKey(target.dataset.treeKey)
  }, [setActiveKey])

  const focusFirstChild = useCallback((parentKey: string): void => {
    const root = rootRef.current
    if (root === null) return
    const items = treeItems(root)
    const index = items.findIndex(item => item.dataset.treeKey === parentKey)
    const child = index < 0 ? undefined : items[index + 1]
    if (child === undefined) return
    const parentLevel = Number(items[index]?.dataset.treeLevel)
    const childLevel = Number(child.dataset.treeLevel)
    if (child.dataset.treeParent !== parentKey
      && !(child.dataset.treeParent === undefined && childLevel > parentLevel)) return
    child.focus()
    if (child.dataset.treeKey !== undefined) setActiveKey(child.dataset.treeKey)
  }, [setActiveKey])

  const focusParent = useCallback((key: string): void => {
    const root = rootRef.current
    if (root === null) return
    const items = treeItems(root)
    const index = items.findIndex(item => item.dataset.treeKey === key)
    if (index < 0) return
    const level = Number(items[index]?.dataset.treeLevel)
    for (let position = index - 1; position >= 0; position -= 1) {
      const candidate = items[position]
      if (candidate !== undefined && Number(candidate.dataset.treeLevel) < level) {
        candidate.focus()
        if (candidate.dataset.treeKey !== undefined) setActiveKey(candidate.dataset.treeKey)
        return
      }
    }
  }, [setActiveKey])

  const typeahead = useCallback((currentKey: string, character: string): void => {
    const root = rootRef.current
    if (root === null) return
    const items = treeItems(root)
    const current = items.findIndex(item => item.dataset.treeKey === currentKey)
    if (current < 0) return
    const now = Date.now()
    const previous = typeaheadSearch.current
    const continuing = previous !== undefined && now - previous.at <= TYPEAHEAD_RESET_MS
    const first = character.toLowerCase()
    let query = continuing ? previous.query + first : first
    const find = (start: number, value: string): number => {
      for (let offset = 0; offset < items.length; offset += 1) {
        const index = (start + offset) % items.length
        const item = items[index]
        if (item !== undefined && treeItemLabel(item).startsWith(value)) return index
      }
      return -1
    }
    // A growing prefix may keep its current match; a fresh search advances past it.
    let match = find(continuing ? current : (current + 1) % items.length, query)
    if (match < 0 && continuing) {
      // A repeated or unmatched character starts a one-character search at the next item.
      query = first
      match = find((current + 1) % items.length, query)
    }
    if (match < 0) { typeaheadSearch.current = undefined; return }
    const target = items[match]
    if (target === undefined) return
    if (target !== items[current]) target.focus()
    typeaheadSearch.current = { query, at: now }
  }, [])

  const pendingDefaultActiveKey = useRef(defaultActiveKey)

  useLayoutEffect(() => {
    pendingDefaultActiveKey.current = defaultActiveKey
  }, [defaultActiveKey])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (root === null) return
    const items = treeItems(root)
    if (items.length === 0) return
    const pending = pendingDefaultActiveKey.current
    if (pending !== undefined && items.some(item => item.dataset.treeKey === pending)) {
      pendingDefaultActiveKey.current = undefined
      setActiveKey(pending)
      return
    }
    if (activeKey !== undefined && items.some(item => item.dataset.treeKey === activeKey)) return
    const preferred = items[0]?.dataset.treeKey
    if (preferred !== undefined) setActiveKey(preferred)
  }, [activeKey, children, defaultActiveKey, setActiveKey])

  const value = useMemo<TreeViewContextValue>(() => ({
    activeKey, setActiveKey, focusKey, focusParent, focusRelative, focusFirstChild, typeahead, resetTypeahead,
  }), [activeKey, focusFirstChild, focusKey, focusParent, focusRelative, setActiveKey, typeahead, resetTypeahead])

  return (
    <div className={className} ref={rootRef} role="tree" aria-label={label}>
      <TreeViewContext.Provider value={value}>
        <TreeItemPlacementContext.Provider value={{ level: 1 }}>
          {children}
        </TreeItemPlacementContext.Provider>
      </TreeViewContext.Provider>
    </div>
  )
}

/** Props for one tree row. */
export interface TreeItemProps {
  readonly itemKey: string
  /** Non-interactive row label content; actions belong in {@link actions}. */
  readonly label: ReactNode
  /** Interactive controls rendered beside, not inside, the tree item. */
  readonly actions?: ReactNode
  readonly children?: ReactNode
  readonly footer?: ReactNode
  readonly expanded?: boolean | undefined
  readonly onToggle?: ((itemKey: string) => void) | undefined
  readonly onActivate?: ((itemKey: string) => void) | undefined
  /** Controlled selected state; only true exposes aria-selected. */
  readonly selected?: boolean | undefined
  /** Participate in selection that follows the tree's active item. */
  readonly selectable?: boolean | undefined
  readonly disabled?: boolean | undefined
  /** Explicit level for a flat tree; nested items derive their level. */
  readonly level?: number | undefined
  readonly posInSet?: number | undefined
  readonly setSize?: number | undefined
  readonly className?: string | undefined
  readonly itemClassName?: string | undefined
  readonly labelClassName?: string | undefined
  readonly labelAttributes?: HTMLAttributes<HTMLDivElement> | undefined
  readonly actionsClassName?: string | undefined
  readonly groupClassName?: string | undefined
  readonly rowAttributes?: TreeAttributes | undefined
  readonly itemAttributes?: TreeAttributes | undefined
  readonly rowRef?: Ref<HTMLDivElement> | undefined
}

/**
 * Render one tree row with its label, optional owned child group, and actions outside the tree item.
 * @param props - item identity, content, expansion, and interaction callbacks.
 * @returns the row wrapper.
 */
export function TreeItem({
  itemKey, label, actions, children, footer, expanded, onToggle, onActivate, selected, selectable, disabled,
  level, posInSet, setSize, className, itemClassName, labelClassName, labelAttributes, actionsClassName, groupClassName,
  rowAttributes, itemAttributes, rowRef,
}: TreeItemProps): ReactNode {
  const tree = useContext(TreeViewContext)
  const placement = useContext(TreeItemPlacementContext)
  if (tree === null) throw new Error('TreeItem must render inside TreeView')
  const labelId = useId()
  const itemLevel = level ?? placement.level
  const hasChildren = children !== undefined
  const expandable = hasChildren || onToggle !== undefined || expanded !== undefined
  const isExpanded = expanded === true
  const externalClick = itemAttributes?.onClick
  const externalKeyDown = itemAttributes?.onKeyDown
  const externalFocus = itemAttributes?.onFocus
  const isSelected = selected === true || (selectable === true && tree.activeKey === itemKey)

  const activate = (): void => {
    if (disabled === true) return
    tree.setActiveKey(itemKey)
    if (onActivate !== undefined) onActivate(itemKey)
    else if (expandable) onToggle?.(itemKey)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget || disabled === true
      || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key.length === 1 && event.key !== ' ' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      tree.typeahead(itemKey, event.key)
      return
    }
    tree.resetTypeahead()
    if (event.shiftKey) return
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        tree.focusRelative(itemKey, 1)
        return
      case 'ArrowUp':
        event.preventDefault()
        tree.focusRelative(itemKey, -1)
        return
      case 'Home':
        event.preventDefault()
        tree.focusRelative(itemKey, 'first')
        return
      case 'End':
        event.preventDefault()
        tree.focusRelative(itemKey, 'last')
        return
      case 'ArrowRight':
        if (expandable && !isExpanded) {
          event.preventDefault()
          onToggle?.(itemKey)
        } else if (expandable && isExpanded) {
          event.preventDefault()
          tree.focusFirstChild(itemKey)
        }
        return
      case 'ArrowLeft':
        if (expandable && isExpanded) {
          event.preventDefault()
          onToggle?.(itemKey)
        } else if (placement.parentKey !== undefined) {
          event.preventDefault()
          tree.focusKey(placement.parentKey)
        } else {
          event.preventDefault()
          tree.focusParent(itemKey)
        }
        return
      case 'Enter':
      case ' ':
        event.preventDefault()
        activate()
        return
      default:
        return
    }
  }

  const handleClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target instanceof Element && event.target.closest('[data-tree-local-action]') !== null) return
    const label = event.currentTarget.querySelector<HTMLElement>(':scope > [data-tree-label]')
    if (label === null || !(event.target instanceof Node)) return
    if (event.target !== event.currentTarget && !label.contains(event.target)) return
    activate()
  }

  return (
    <div
      {...rowAttributes}
      ref={rowRef}
      className={clsx(css.row, className, rowAttributes?.className)}
      data-tree-row-key={itemKey}
    >
      <div
        {...itemAttributes}
        role="treeitem"
        className={clsx(css.item, itemClassName, itemAttributes?.className)}
        data-tree-key={itemKey}
        data-tree-parent={placement.parentKey}
        data-tree-level={itemLevel}
        aria-level={itemLevel}
        aria-expanded={expandable ? isExpanded : undefined}
        aria-selected={isSelected ? true : undefined}
        aria-disabled={disabled === true ? true : undefined}
        aria-posinset={posInSet}
        aria-setsize={setSize}
        aria-labelledby={labelId}
        tabIndex={disabled === true ? -1 : tree.activeKey === itemKey ? 0 : -1}
        onClick={(event) => {
          externalClick?.(event)
          if (!event.defaultPrevented) handleClick(event)
        }}
        onFocus={(event) => {
          if (event.target !== event.currentTarget) return
          externalFocus?.(event)
          tree.resetTypeahead()
          tree.setActiveKey(itemKey)
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return
          externalKeyDown?.(event)
          if (!event.defaultPrevented) handleKeyDown(event)
        }}
      >
        <div
          {...labelAttributes}
          id={labelId}
          data-tree-label=""
          className={clsx(css.label, labelClassName, labelAttributes?.className)}
        >
          {label}
        </div>
        {hasChildren && isExpanded && (
          <div role="group" className={clsx(css.group, groupClassName)}>
            <TreeItemPlacementContext.Provider value={{ parentKey: itemKey, level: itemLevel + 1 }}>
              {children}
            </TreeItemPlacementContext.Provider>
          </div>
        )}
      </div>
      {actions !== undefined && (
        <div className={clsx(css.actions, actionsClassName)} data-tree-actions="">
          {actions}
        </div>
      )}
      {footer}
    </div>
  )
}
