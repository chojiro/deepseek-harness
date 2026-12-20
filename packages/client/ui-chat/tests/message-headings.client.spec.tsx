// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import type { AssistantBlock } from '../src/client/contract/snapshot.ts'
import { AssistantMarkdown, type AssistantMarkdownProps } from '../src/client/chat/AssistantMarkdown.tsx'
import { useDisclosure } from '../src/client/chat/use-disclosure.ts'
import { useSearchableHidden } from '../src/client/chat/searchable-hidden.ts'
import { en } from '../src/client/locale.ts'
import { renderReasoningSlot, unusedImageLoader } from './reasoning-component-fixture.tsx'
import { useDetailedPresentation } from './presentation-fixture.client.ts'

afterEach(cleanup)

const props: Omit<AssistantMarkdownProps, 'blocks' | 'streaming'> = {
  renderSlot: renderReasoningSlot,
  useDisclosure,
  useGroupAction: useSearchableHidden,
  usePresentation: useDetailedPresentation,
  loadImage: unusedImageLoader,
  t: makeTranslate(en, commonEn),
}

const mixed: readonly AssistantBlock[] = [
  { kind: 'reasoning', text: 'Checking the details' },
  { kind: 'text', text: 'The answer' },
  { kind: 'tool-call', callId: 'call-1', name: 'read', argsRaw: '{}' },
]

describe('message headings', () => {
  it('exposes the assistant reply heading as a level-two heading while streaming', () => {
    const view = render(<AssistantMarkdown {...props} blocks={mixed} groupPart="response" streaming />)
    const heading = view.getByRole('heading', { level: 2, name: 'Assistant message' })

    expect(heading.tagName).toBe('H2')
    expect(heading.closest('[aria-hidden="true"], [hidden], [inert]')).toBeNull()
    expect(view.getAllByRole('heading', { level: 2 })).toEqual([heading])
  })

  it('keeps the streaming heading mounted as reply chunks grow', () => {
    const first: readonly AssistantBlock[] = [{ kind: 'text', text: 'The' }]
    const view = render(<AssistantMarkdown {...props} blocks={first} groupPart="response" streaming />)
    const heading = view.getByRole('heading', { level: 2, name: 'Assistant message' })

    view.rerender(<AssistantMarkdown {...props} blocks={mixed} groupPart="response" streaming />)
    expect(view.getByRole('heading', { level: 2, name: 'Assistant message' })).toBe(heading)
    view.rerender(<AssistantMarkdown {...props} blocks={[...mixed, { kind: 'text', text: ' continues' }]}
      groupPart="response" streaming />)
    expect(view.getByRole('heading', { level: 2, name: 'Assistant message' })).toBe(heading)
    view.rerender(<AssistantMarkdown {...props} blocks={[...mixed, { kind: 'text', text: ' continues' }]}
      groupPart="response" streaming={false} />)
    expect(view.getByRole('heading', { level: 2, name: 'Assistant message' })).toBe(heading)
    expect(view.getAllByRole('heading', { level: 2 })).toEqual([heading])
  })

  it('adds the heading only to the response part, not reasoning carrying the same blocks', () => {
    const reasoning = render(<AssistantMarkdown {...props} blocks={mixed} groupPart="reasoning" streaming={false} />)
    expect(reasoning.queryByRole('heading', { level: 2 })).toBeNull()

    const response = render(<AssistantMarkdown {...props} blocks={mixed} groupPart="response" streaming={false} />)
    expect(response.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent))
      .toEqual(['Assistant message'])
  })

  it('does not add a heading for tool-call-only output or an empty streaming shell', () => {
    const toolOnly: readonly AssistantBlock[] = [
      { kind: 'tool-call', callId: 'call-1', name: 'read', argsRaw: '{}' },
    ]
    for (const streaming of [true, false]) {
      const view = render(<AssistantMarkdown {...props} blocks={toolOnly} groupPart="response" streaming={streaming} />)
      expect(view.queryByRole('heading', { level: 2 })).toBeNull()
      cleanup()
    }
  })
})
