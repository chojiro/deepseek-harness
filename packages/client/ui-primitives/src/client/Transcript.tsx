import { useId } from 'react'
import type { ReactNode } from 'react'
import { MarkdownText } from './markdown/MarkdownText.tsx'
import type { MarkdownLabels } from './markdown/MarkdownText.tsx'
import css from './Transcript.module.css'

/** A visible answer block or a part of the provider's work process. */
export type TranscriptBlock =
  | { kind: 'text'; text: string }
  | { kind: 'reasoning'; text: string; summary?: boolean }
  | { kind: 'tool-call'; callId: string; name: string; arguments: string }
  | { kind: 'tool-result'; callId: string; name?: string; output: string; isError?: boolean }
  | { kind: 'unsupported'; label: string }

/** One indexed message from a provider-neutral transcript. */
export interface TranscriptMessage {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly timestamp?: string
  readonly blocks: readonly TranscriptBlock[]
}

/** The fixed interface copy used by transcript block renderers. */
export interface TranscriptLabels {
  readonly userHeading: string
  readonly assistantHeading: string
  readonly userSender: string
  readonly assistantSender: string
  readonly reasoning: string
  readonly reasoningSummary: string
  readonly toolCall: string
  readonly toolResult: string
  readonly toolError: string
  readonly unsupported: string
  readonly markdown: MarkdownLabels
}

/** Visually hidden heading used by the normal chat and indexed transcripts. */
export function MessageHeading({ children, id, visuallyHidden = false }: {
  children: ReactNode
  id?: string
  visuallyHidden?: boolean
}) {
  return <h2 id={id} className={visuallyHidden ? css.visuallyHidden : css.messageHeading}>{children}</h2>
}

function Disclosure({ label, children, error = false }: { label: ReactNode; children: ReactNode; error?: boolean }) {
  return (
    <details className={css.disclosure} data-transcript-disclosure data-error={error || undefined}>
      <summary className={css.disclosureSummary}>{label}</summary>
      <div className={css.disclosureBody}>{children}</div>
    </details>
  )
}

function Block({ block, labels }: { block: TranscriptBlock; labels: TranscriptLabels }) {
  switch (block.kind) {
    case 'text':
      return (
        <div className={css.textBlock} data-transcript-block="text">
          <MarkdownText text={block.text} labels={labels.markdown} />
        </div>
      )
    case 'reasoning':
      if (block.text.trim() === '') return null
      return (
        <Disclosure label={block.summary === true ? labels.reasoningSummary : labels.reasoning}>
          <div className={css.reasoningBody} data-transcript-block="reasoning">
            <MarkdownText text={block.text} labels={labels.markdown} variant="compact" />
          </div>
        </Disclosure>
      )
    case 'tool-call':
      return (
        <Disclosure label={<><span className={css.blockKind}>{labels.toolCall}</span>{block.name}</>}>
          <pre className={css.codeBody} data-transcript-block="tool-call">{block.arguments || ' '}</pre>
        </Disclosure>
      )
    case 'tool-result':
      return (
        <Disclosure
          error={block.isError === true}
          label={<><span className={css.blockKind}>{block.isError === true ? labels.toolError : labels.toolResult}</span>{block.name}</>}
        >
          <pre className={css.codeBody} data-transcript-block="tool-result">{block.output || ' '}</pre>
        </Disclosure>
      )
    case 'unsupported':
      return <div className={css.unsupported} data-transcript-block="unsupported">{labels.unsupported}: {block.label}</div>
  }
}

function BlockList({ blocks, labels }: { blocks: readonly TranscriptBlock[]; labels: TranscriptLabels }) {
  return <>{blocks.map((block, index) => <Block key={index} block={block} labels={labels} />)}</>
}

/**
 * Render one message using DSH's real Markdown component and heading semantics.
 * Provider chrome is passed by the caller; blocks stay provider-neutral.
 */
export function TranscriptMessageView({ message, labels }: {
  message: TranscriptMessage
  labels: TranscriptLabels
}) {
  const headingId = useId()
  const heading = message.role === 'user' ? labels.userHeading : labels.assistantHeading
  const sender = message.role === 'user' ? labels.userSender : labels.assistantSender
  const timestamp = message.timestamp === undefined ? undefined : new Date(message.timestamp)
  return (
    <article className={css.message} data-transcript-message={message.id} data-role={message.role} aria-labelledby={headingId}>
      <MessageHeading id={headingId} visuallyHidden>{heading}</MessageHeading>
      <div className={css.meta} aria-hidden="true">
        <span className={css.sender}>{sender}</span>
        {timestamp !== undefined && !Number.isNaN(timestamp.getTime())
          && <time className={css.time} dateTime={timestamp.toISOString()}>{timestamp.toLocaleString()}</time>}
      </div>
      <div className={css.body}>
        <BlockList blocks={message.blocks} labels={labels} />
      </div>
    </article>
  )
}

/** One visible message or a contiguous folded process segment. */
export type TranscriptTurnEntry =
  | { readonly kind: 'message'; readonly message: TranscriptMessage }
  | { readonly kind: 'process'; readonly messages: readonly TranscriptMessage[] }

/** The visible answer and the process items that a completed-turn fold contains. */
export interface TranscriptTurnPartition {
  readonly process: readonly TranscriptMessage[]
  readonly visible: readonly TranscriptMessage[]
  readonly answer: readonly TranscriptMessage[]
  readonly entries: readonly TranscriptTurnEntry[]
}

/** The last visible answer before each later user input, without inventing one for an unanswered section. */
function retainedAnswerIds(messages: readonly TranscriptMessage[]): Set<string> {
  const answers = new Set<string>()
  let candidate: string | undefined
  for (const message of messages) {
    if (message.role === 'user') {
      if (candidate !== undefined) answers.add(candidate)
      candidate = undefined
      continue
    }
    if (message.blocks.some(block => block.kind === 'tool-call' || block.kind === 'tool-result')) {
      candidate = undefined
      continue
    }
    if (message.blocks.some(block => block.kind === 'text' && block.text.trim() !== '')) candidate = message.id
  }
  return answers
}

/**
 * Split a completed turn without duplicating rendering policy.
 *
 * An answer is the last assistant message carrying visible text and no tool
 * activity. Only completed turns fold. With "all", intermediate assistant
 * replies stay visible but their reasoning and tool activity still fold.
 */
export function partitionTranscriptTurn(
  messages: readonly TranscriptMessage[],
  answerId: string | null | undefined,
  status: 'open' | 'completed' | 'stopped' | 'failed',
  foldedReplies: 'all' | 'final',
): TranscriptTurnPartition {
  const foldable = status === 'completed' && answerId != null
  if (!foldable) {
    return {
      process: [], visible: messages, answer: [],
      entries: messages.map(message => ({ kind: 'message' as const, message })),
    }
  }
  const process: TranscriptMessage[] = []
  const visible: TranscriptMessage[] = []
  const answer: TranscriptMessage[] = []
  const entries: TranscriptTurnEntry[] = []
  const pendingProcess: TranscriptMessage[] = []
  const retained = foldedReplies === 'final' ? retainedAnswerIds(messages) : new Set<string>()
  retained.add(answerId)
  const flushProcess = () => {
    if (pendingProcess.length === 0) return
    process.push(...pendingProcess)
    entries.push({ kind: 'process', messages: pendingProcess.slice() })
    pendingProcess.length = 0
  }
  for (const message of messages) {
    if (message.role === 'user') {
      flushProcess()
      visible.push(message)
      entries.push({ kind: 'message', message })
      continue
    }
    const processBlocks = message.blocks.filter(block => block.kind !== 'text')
    const textBlocks = message.blocks.filter(block => block.kind === 'text')
    const hasText = textBlocks.some(block => block.text.trim() !== '')
    const showText = () => {
      flushProcess()
      const visibleMessage = { ...message, blocks: textBlocks }
      visible.push(visibleMessage)
      entries.push({ kind: 'message', message: visibleMessage })
    }
    if (message.id === answerId && hasText) {
      if (processBlocks.length > 0) pendingProcess.push({ ...message, id: `${message.id}:inline`, blocks: processBlocks })
      showText()
      answer.push(message)
      continue
    }
    if (foldedReplies === 'all' && hasText) {
      if (processBlocks.length > 0) pendingProcess.push({ ...message, blocks: processBlocks })
      showText()
      continue
    }
    if (foldedReplies === 'final' && retained.has(message.id) && hasText) {
      if (processBlocks.length > 0) pendingProcess.push({ ...message, id: `${message.id}:inline`, blocks: processBlocks })
      showText()
      answer.push(message)
      continue
    }
    pendingProcess.push(message)
  }
  flushProcess()
  return { process, visible, answer, entries }
}

/**
 * Render a turn with collapsed process disclosures and only its answers
 * outside it. Liveness/stop failures keep their process content expanded.
 */
export function TranscriptTurnView({ messages, answerId, status, foldedReplies, labels, processLabel = 'Process' }: {
  messages: readonly TranscriptMessage[]
  answerId: string | null | undefined
  status: 'open' | 'completed' | 'stopped' | 'failed'
  foldedReplies: 'all' | 'final'
  labels: TranscriptLabels
  processLabel?: string
}) {
  const parts = partitionTranscriptTurn(messages, answerId, status, foldedReplies)
  return (
    <div className={css.turn} data-transcript-turn-status={status}>
      {parts.entries.map(entry => entry.kind === 'process'
        ? (
          <div key={`process:${entry.messages[0]?.id ?? ''}`} className={css.process} data-transcript-process>
            <Disclosure label={`${processLabel} (${entry.messages.length})`}>
              <div className={css.processBody}>
                {entry.messages.map(message => <TranscriptMessageView key={message.id} message={message} labels={labels} />)}
              </div>
            </Disclosure>
          </div>
        )
        : <TranscriptMessageView key={entry.message.id} message={entry.message} labels={labels} />)}
    </div>
  )
}
