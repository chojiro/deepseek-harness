// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  TranscriptMessageView, TranscriptTurnView, partitionTranscriptTurn,
  type TranscriptLabels, type TranscriptMessage,
} from '../src/client/index.ts'

afterEach(cleanup)

const labels: TranscriptLabels = {
  userHeading: 'User message',
  assistantHeading: 'Assistant message',
  userSender: 'You',
  assistantSender: 'Codex',
  reasoning: 'Reasoning',
  reasoningSummary: 'Reasoning summary',
  toolCall: 'Tool call',
  toolResult: 'Tool result',
  toolError: 'Tool error',
  unsupported: 'Not included',
  markdown: { code: { copyLabel: 'Copy', copiedLabel: 'Copied' }, footnotes: 'Footnotes' },
}

const user: TranscriptMessage = {
  id: 'u1', role: 'user', timestamp: '2026-12-22T10:00:00Z',
  blocks: [{ kind: 'text', text: '**Please** inspect this.' }],
}
const intermediate: TranscriptMessage = {
  id: 'a1', role: 'assistant',
  blocks: [
    { kind: 'reasoning', text: 'Consider the table.', summary: true },
    { kind: 'text', text: 'I will check the file.' },
  ],
}
const final: TranscriptMessage = {
  id: 'a2', role: 'assistant',
  blocks: [
    { kind: 'reasoning', text: 'Final check.', summary: true },
    { kind: 'text', text: '# Result\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```ts\nconst answer = 42\n```' },
  ],
}

describe('shared transcript presentation', () => {
  it('renders normal Markdown and associates an accessible h2 with the message', () => {
    const { container } = render(<TranscriptMessageView message={final} labels={labels} />)
    const article = container.querySelector('article')!
    const heading = container.querySelector('h2')!
    expect(article.getAttribute('aria-labelledby')).toBe(heading.id)
    expect(heading.textContent).toBe('Assistant message')
    expect(heading.className).toContain('visuallyHidden')
    expect(container.querySelector('h1')?.textContent).toBe('Result')
    expect(container.querySelector('table td')?.textContent).toBe('1')
    expect(container.querySelector('pre code')?.textContent).toContain('const answer = 42')
  })

  it('renders reasoning and tool activity through the shared block vocabulary', () => {
    const message: TranscriptMessage = {
      id: 'a1', role: 'assistant',
      blocks: [
        { kind: 'reasoning', text: 'A short **summary**.', summary: true },
        { kind: 'tool-call', callId: 'call-1', name: 'read_file', arguments: '{"path":"README.md"}' },
        { kind: 'tool-result', callId: 'call-1', name: 'read_file', output: '# Notes' },
        { kind: 'unsupported', label: 'input_image' },
      ],
    }
    const { container } = render(<TranscriptMessageView message={message} labels={labels} />)
    expect(container.querySelectorAll('details')).toHaveLength(3)
    expect(container.querySelector('[data-transcript-block="reasoning"]')?.textContent).toContain('summary')
    expect(container.querySelector('[data-transcript-block="tool-call"]')?.textContent).toContain('README.md')
    expect(container.querySelector('[data-transcript-block="tool-result"]')?.textContent).toContain('# Notes')
    expect(container.querySelector('[data-transcript-block="unsupported"]')?.textContent).toContain('input_image')
  })

  it('hides intermediate replies and reasoning when the completed turn folds to its final answer', () => {
    const messages = [user, intermediate, final]
    const finalOnly = partitionTranscriptTurn(messages, 'a2', 'completed', 'final')
    expect(finalOnly.visible.map(message => message.id)).toEqual(['u1', 'a2'])
    expect(finalOnly.visible[1]?.blocks.map(block => block.kind)).toEqual(['text'])
    expect(finalOnly.process.map(message => message.id)).toEqual(['a1', 'a2:inline'])
    expect(finalOnly.process[0]?.blocks.map(block => block.kind)).toEqual(['reasoning', 'text'])

    const allReplies = partitionTranscriptTurn(messages, 'a2', 'completed', 'all')
    expect(allReplies.visible.map(message => message.id)).toEqual(['u1', 'a1', 'a2'])
    expect(allReplies.visible[1]?.blocks.map(block => block.kind)).toEqual(['text'])
    expect(allReplies.process.map(message => message.id)).toEqual(['a1', 'a2:inline'])
  })

  it('treats a whitespace-only assistant text block as process, not a visible reply', () => {
    const blank: TranscriptMessage = {
      id: 'a1', role: 'assistant',
      blocks: [
        { kind: 'reasoning', text: 'analysis', summary: true },
        { kind: 'text', text: '   ' },
      ],
    }
    const parts = partitionTranscriptTurn([user, blank, final], 'a2', 'completed', 'all')
    expect(parts.visible.map(message => message.id)).toEqual(['u1', 'a2'])
    expect(parts.process.map(message => message.id)).toEqual(['a1', 'a2:inline'])
  })

  it('keeps every interleaved section answer and puts its process after the user message', () => {
    const firstAnswer: TranscriptMessage = {
      id: 'a1', role: 'assistant',
      blocks: [
        { kind: 'reasoning', text: 'first analysis', summary: true },
        { kind: 'text', text: 'first answer' },
      ],
    }
    const secondUser: TranscriptMessage = {
      id: 'u2', role: 'user', blocks: [{ kind: 'text', text: 'follow up' }],
    }
    const laterWork: TranscriptMessage = {
      id: 'a2', role: 'assistant', blocks: [{ kind: 'reasoning', text: 'second analysis', summary: true }],
    }
    const last: TranscriptMessage = { ...final, id: 'a3' }
    const messages = [user, firstAnswer, secondUser, laterWork, last]
    const parts = partitionTranscriptTurn(messages, 'a3', 'completed', 'final')
    expect(parts.visible.map(message => message.id)).toEqual(['u1', 'a1', 'u2', 'a3'])
    expect(parts.visible[1]?.blocks.map(block => block.kind)).toEqual(['text'])
    expect(parts.process.map(message => message.id)).toEqual(['a1:inline', 'a2', 'a3:inline'])
    expect(parts.answer.map(message => message.id)).toEqual(['a1', 'a3'])

    const { container } = render(<TranscriptTurnView
      messages={messages}
      answerId="a3"
      status="completed"
      foldedReplies="final"
      labels={labels}
      processLabel="Worked for 2s"
    />)
    const order = [...container.querySelector('[data-transcript-turn-status]')!.children].map(node =>
      node.hasAttribute('data-transcript-process') ? 'process' : node.getAttribute('data-transcript-message'))
    expect(order).toEqual(['u1', 'process', 'a1', 'u2', 'process', 'a3'])
  })

  it('does not auto-fold an open or failed turn', () => {
    expect(partitionTranscriptTurn([user, intermediate, final], 'a2', 'open', 'final').process).toEqual([])
    expect(partitionTranscriptTurn([user, intermediate, final], 'a2', 'failed', 'final').process).toEqual([])
  })

  it('renders the collapsed process separately from the final answer', () => {
    const { container } = render(<TranscriptTurnView
      messages={[user, intermediate, final]}
      answerId="a2"
      status="completed"
      foldedReplies="final"
      labels={labels}
      processLabel="Worked for 2s"
    />)
    const process = container.querySelector('[data-transcript-process]')!
    expect(process.textContent).toContain('I will check the file.')
    expect(process.textContent).toContain('Consider the table.')
    const outside = [...container.querySelectorAll('[data-transcript-message]')]
      .filter(node => !process.contains(node))
      .map(node => node.getAttribute('data-transcript-message'))
    expect(outside).toEqual(['u1', 'a2'])
    expect(container.querySelector('[data-transcript-turn-status="completed"]')).not.toBeNull()
  })
})
