// @vitest-environment jsdom
/** F6 traversal follows the frame's visible sections and restores each section's last control. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ShortcutFixedCommand, ShortcutFixedInput, ShortcutGesture } from '@deepseek-ai/dsh-client-shortcuts/client'
import { cycleFocusSections, installFocusSections } from '../src/client/focus-sections.ts'

afterEach(() => { document.body.innerHTML = '' })

function byId(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (element === null) throw new Error(`missing fixture element: ${id}`)
  return element
}

function fixture(): void {
  document.body.innerHTML = [
    '<div data-focus-section="sidebar"><button id="s1">s1</button><button id="s2">s2</button></div>',
    '<div data-focus-section="main"><button id="m1">m1</button></div>',
    '<div data-focus-section="rightbar" hidden><button id="r1">r1</button></div>',
    '<div data-focus-section="empty"><span>empty</span></div>',
    '<div data-focus-section="inert" inert><button id="i1">i1</button></div>',
    '<div data-focus-section="disabled"><button id="d1" disabled>d1</button></div>',
    '<div data-focus-section="programmatic"><button id="p1" tabindex="-1">p1</button></div>',
  ].join('')
}

describe('cycleFocusSections', () => {
  it('cycles visible sections forward and backward, wrapping and ignoring unavailable sections', () => {
    fixture()
    const memory = new Map<HTMLElement, HTMLElement>()
    const s1 = byId('s1')
    const m1 = byId('m1')
    s1.focus()
    expect(cycleFocusSections(document, false, memory)).toBe(true)
    expect(document.activeElement).toBe(m1)
    expect(cycleFocusSections(document, false, memory)).toBe(true)
    expect(document.activeElement).toBe(s1)
    expect(cycleFocusSections(document, true, memory)).toBe(true)
    expect(document.activeElement).toBe(m1)
    expect(cycleFocusSections(document, true, memory)).toBe(true)
    expect(document.activeElement).toBe(s1)
  })

  it('starts at the first or last section when focus is outside every section', () => {
    fixture()
    const memory = new Map<HTMLElement, HTMLElement>()
    byId('s1').focus()
    ;(document.activeElement as HTMLElement).blur()
    expect(cycleFocusSections(document, false, memory)).toBe(true)
    expect(document.activeElement).toBe(byId('s1'))
    ;(document.activeElement as HTMLElement).blur()
    expect(cycleFocusSections(document, true, memory)).toBe(true)
    expect(document.activeElement).toBe(byId('m1'))
  })

  it('remembers the last control in each section, with a fallback when it becomes unavailable', () => {
    fixture()
    const memory = new Map<HTMLElement, HTMLElement>()
    const s1 = byId('s1')
    const s2 = byId('s2')
    const m1 = byId('m1')
    s2.focus()
    expect(cycleFocusSections(document, false, memory)).toBe(true)
    expect(document.activeElement).toBe(m1)
    expect(cycleFocusSections(document, true, memory)).toBe(true)
    expect(document.activeElement).toBe(s2)
    expect(cycleFocusSections(document, false, memory)).toBe(true)
    expect(document.activeElement).toBe(m1)
    s2.setAttribute('disabled', '')
    expect(cycleFocusSections(document, true, memory)).toBe(true)
    expect(document.activeElement).toBe(s1)
  })

  it('does not move while the focused section is the only available one', () => {
    document.body.innerHTML = '<div data-focus-section="main"><button id="m1">m1</button></div>'
    const memory = new Map<HTMLElement, HTMLElement>()
    byId('m1').focus()
    expect(cycleFocusSections(document, false, memory)).toBe(false)
    expect(cycleFocusSections(document, true, memory)).toBe(false)
    expect(document.activeElement).toBe(byId('m1'))
  })

  it('enters a roving tree at its current row after the remembered row lost its Tab stop', () => {
    document.body.innerHTML = [
      '<div data-focus-section="sidebar">',
      '  <button id="toggle">toggle</button>',
      '  <div role="tree">',
      '    <div role="treeitem" id="old" tabindex="-1">old</div>',
      '    <div role="treeitem" id="chosen" tabindex="0">chosen</div>',
      '  </div>',
      '</div>',
      '<div data-focus-section="main"><button id="m1">m1</button></div>',
    ].join('')
    const memory = new Map<HTMLElement, HTMLElement>()
    const old = byId('old')
    old.focus()
    expect(cycleFocusSections(document, false, memory)).toBe(true)
    expect(document.activeElement).toBe(byId('m1'))
    old.tabIndex = -1
    byId('chosen').tabIndex = 0
    expect(cycleFocusSections(document, true, memory)).toBe(true)
    expect(document.activeElement).toBe(byId('chosen'))
  })
})

describe('installFocusSections', () => {
  function install() {
    fixture()
    let listener: ((input: ShortcutFixedInput) => void) | undefined
    let command: ShortcutFixedCommand | undefined
    const disposeCommand = vi.fn()
    const disposeInput = vi.fn()
    const dispose = installFocusSections({
      registerFixed: (value) => { command = value; return disposeCommand },
      observeFixedInput: (value) => { listener = value; return disposeInput },
    }, () => 'Move focus between sections')
    return { dispose, disposeCommand, disposeInput, command, listener: listener! }
  }

  function press(listener: (input: ShortcutFixedInput) => void, init: Partial<ShortcutGesture> = {}): ReturnType<typeof vi.fn> {
    const consume = vi.fn()
    listener({
      type: 'keydown',
      gesture: {
        code: 'F6', control: false, alt: false, shift: false, meta: false,
        repeat: false, composing: false, defaultPrevented: false, ...init,
      },
      context: { region: 'page', modal: null, target: document.body },
      consume,
    })
    return consume
  }

  it('reserves F6 and Shift+F6 and releases both registrations on dispose', () => {
    const installed = install()
    expect(installed.command).toMatchObject({
      id: 'focus.sections',
      keys: ['F6', 'Shift+F6'],
      bindings: [{ code: 'F6', modifiers: [] }, { code: 'F6', modifiers: ['shift'] }],
      group: 'application',
    })
    installed.dispose()
    expect(installed.disposeInput).toHaveBeenCalledOnce()
    expect(installed.disposeCommand).toHaveBeenCalledOnce()
  })

  it('remembers ordinary focus changes before the first F6 press', () => {
    fixture()
    const installed = install()
    byId('s2').focus()
    byId('m1').focus()
    expect(press(installed.listener).mock.calls).toHaveLength(1)
    expect(document.activeElement).toBe(byId('s2'))
  })

  it('moves forward and backward, consumes handled input, and ignores other gestures and modals', () => {
    fixture()
    const installed = install()
    const listener = installed.listener
    byId('s1').focus()
    expect(press(listener).mock.calls).toHaveLength(1)
    expect(document.activeElement).toBe(byId('m1'))
    expect(press(listener, { shift: true }).mock.calls).toHaveLength(1)
    expect(document.activeElement).toBe(byId('s1'))
    const ignored: Partial<ShortcutGesture>[] = [
      { code: 'F7' }, { control: true }, { alt: true }, { meta: true },
      { repeat: true }, { composing: true }, { defaultPrevented: true },
    ]
    for (const gesture of ignored) {
      const consume = press(listener, gesture)
      expect(consume).not.toHaveBeenCalled()
    }
    expect(document.activeElement).toBe(byId('s1'))
    const consume = vi.fn()
    listener({
      type: 'keydown',
      gesture: { code: 'F6', control: false, alt: false, shift: false, meta: false, repeat: false, composing: false, defaultPrevented: false },
      context: { region: 'page', modal: 'settings', target: document.body },
      consume,
    })
    expect(consume).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(byId('s1'))
  })
})
