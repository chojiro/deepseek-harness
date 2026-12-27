/** F6 focus traversal across the frame's visible sections. */
import type { ShortcutCommandId, ShortcutFixedCommand, Shortcuts } from '@deepseek-ai/dsh-client-shortcuts/client'

const SECTION_SELECTOR = '[data-focus-section]'
const FOCUSABLE_SELECTOR = [
  'a[href]', 'area[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea',
  'iframe', 'summary', 'audio[controls]', 'video[controls]', '[contenteditable="true"]',
  '[contenteditable=""]', '[tabindex]',
].join(',')

/** Whether an element is connected, exposed, and rendered. */
function isShown(element: HTMLElement): boolean {
  if (!element.isConnected || element.closest('[inert], [hidden], [aria-hidden="true"]') !== null) return false
  return typeof element.checkVisibility !== 'function' || element.checkVisibility({ checkVisibilityCSS: true })
}

/** Whether an element can receive Tab focus and is currently visible. */
function isTabbable(element: HTMLElement): boolean {
  return element.tabIndex >= 0 && !element.matches(':disabled') && isShown(element)
}

/** Visible sections in document order with their current Tab stops. */
function availableSections(document: Document): { section: HTMLElement; controls: HTMLElement[] }[] {
  return Array.from(document.querySelectorAll<HTMLElement>(SECTION_SELECTOR)).flatMap((section) => {
    if (!isShown(section)) return []
    const controls = Array.from(section.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isTabbable)
    return controls.length === 0 ? [] : [{ section, controls }]
  })
}

/**
 * Move focus to the next or previous visible section, wrapping at the ends.
 * A section returns to its last focused control when that control is still available.
 * @param document - product document whose marked sections are traversed.
 * @param backwards - whether Shift+F6 selects the previous section.
 * @param lastFocused - per-install memory of the last focused control in each section.
 * @returns whether focus moved.
 */
export function cycleFocusSections(document: Document, backwards: boolean, lastFocused: Map<HTMLElement, HTMLElement>): boolean {
  const sections = availableSections(document)
  if (sections.length === 0) return false
  const active = document.activeElement
  const current = active instanceof HTMLElement ? sections.findIndex(({ section }) => section.contains(active)) : -1
  if (current >= 0 && sections.length === 1) return false
  const currentSection = current >= 0 ? sections[current] : undefined
  if (currentSection !== undefined && active instanceof HTMLElement) lastFocused.set(currentSection.section, active)
  const next = current < 0
    ? backwards ? sections.length - 1 : 0
    : (current + (backwards ? -1 : 1) + sections.length) % sections.length
  const nextSection = sections[next]
  if (nextSection === undefined) return false
  const { section, controls } = nextSection
  const remembered = lastFocused.get(section)
  let target = remembered !== undefined && section.contains(remembered) && isTabbable(remembered)
    ? remembered
    : undefined
  if (target === undefined && remembered !== undefined && section.contains(remembered)) {
    // A roving tree moves its Tab stop to a new row; enter at that current row instead of the section's top.
    const tree = remembered.closest<HTMLElement>('[role="tree"]')
    const active = tree !== null && section.contains(tree)
      ? tree.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')
      : null
    if (active !== null && isTabbable(active)) target = active
  }
  target ??= controls[0]
  if (target === undefined) return false
  target.focus()
  return true
}

/**
 * Register the fixed F6 / Shift+F6 command and route it through the visible sections.
 * @param shortcuts - window shortcut service.
 * @param label - localized command label.
 * @returns disposer releasing the fixed command and its input listener.
 */
export function installFocusSections(
  shortcuts: Pick<Shortcuts, 'registerFixed' | 'observeFixedInput'>,
  label: () => string,
): () => void {
  const lastFocused = new Map<HTMLElement, HTMLElement>()
  const onFocusIn = (event: FocusEvent): void => {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const section = target.closest<HTMLElement>('[data-focus-section]')
    if (section !== null) lastFocused.set(section, target)
  }
  const document = typeof globalThis.document === 'undefined' ? undefined : globalThis.document
  document?.addEventListener('focusin', onFocusIn, true)
  const command: ShortcutFixedCommand = {
    id: 'focus.sections' as ShortcutCommandId,
    label,
    keys: ['F6', 'Shift+F6'],
    bindings: [{ code: 'F6', modifiers: [] }, { code: 'F6', modifiers: ['shift'] }],
    group: 'application',
  }
  const disposeCommand = shortcuts.registerFixed(command)
  const disposeInput = shortcuts.observeFixedInput((input) => {
    if (input.type === 'reset') return
    const { gesture, context } = input
    if (gesture.code !== 'F6' || gesture.repeat || gesture.composing || gesture.defaultPrevented
      || gesture.control || gesture.alt || gesture.meta || context.modal !== null) return
    const document = context.target?.ownerDocument
    if (document === undefined) return
    input.consume()
    cycleFocusSections(document, gesture.shift, lastFocused)
  })
  return () => {
    document?.removeEventListener('focusin', onFocusIn, true)
    disposeInput()
    disposeCommand()
  }
}
