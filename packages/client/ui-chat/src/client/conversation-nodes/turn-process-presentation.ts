import { isVisibleChatNode } from '../contract/chat-visibility.ts'
import type { ChatNode } from '../contract/chat-nodes.ts'
import type {
  ChatLocationNodeIndex, ChatNodeStore, ChatTurnProcessPresentation,
} from '../contract/snapshot.ts'
import type { TurnProcessSpec } from '../contract/turn-process.ts'
import { isAtOrOutside } from '../contract/group-tree.ts'
import { hasAssistantReplyContent } from '../contract/assistant-content.ts'

function nodeTurn(node: ChatNode | undefined): number | undefined {
  const location = node?.location
  return location?.kind === 'turn' || location?.kind === 'step' ? location.turn.turn : undefined
}

function samePresentation(
  left: ChatTurnProcessPresentation | undefined,
  right: ChatTurnProcessPresentation | undefined,
): boolean {
  return left === right || (left !== undefined && right !== undefined
    && left.spec === right.spec
    && left.turn === right.turn
    && left.turnStarted === right.turnStarted
    && left.turnClosed === right.turnClosed
    && left.hasExternalProcess === right.hasExternalProcess
    && left.hasNonReplyProcess === right.hasNonReplyProcess
    && left.hasFoldableProcess === right.hasFoldableProcess
    && left.hasInterleavedInput === right.hasInterleavedInput
    && left.hasInterleavedUserInput === right.hasInterleavedUserInput
    && sameNumbers(left.interleavedAnswerSteps, right.interleavedAnswerSteps))
}

function sameNumbers(left: readonly number[], right: readonly number[]): boolean {
  return left === right || (left.length === right.length && left.every((value, index) => value === right[index]))
}

/**
 * Keep the reply that closes each interleaved section. A section that never
 * produced an answer still folds its process; no reply is invented or retained.
 */
function interleavedAnswerSteps(
  keys: readonly string[],
  nodes: ChatNodeStore,
  spec: TurnProcessSpec,
): readonly number[] {
  const answers: number[] = []
  let candidate: number | undefined
  let inputs = 0
  for (const key of keys) {
    const node = nodes.get(key) as ChatNode | undefined
    if (node === undefined || !isVisibleChatNode(node)) continue
    if (node.kind === 'user' && isAtOrOutside(node, 'input')) {
      inputs += 1
      if (inputs > 1 && candidate !== undefined) answers.push(candidate)
      candidate = undefined
      continue
    }
    if (isAtOrOutside(node, 'turn')) continue
    if (node.kind === 'assistant-step') {
      if (node.data.blocks.some(block => block.kind === 'tool-call')) candidate = undefined
      else if (hasAssistantReplyContent(node.data.blocks)) candidate = node.data.step
    } else if (node.kind === 'tool-call' || node.kind === 'model-retry') {
      candidate = undefined
    }
  }
  if (candidate !== undefined && candidate === spec.answerStep) answers.push(candidate)
  return [...new Set(answers)]
}

function derivePresentation(
  turn: number,
  locations: ChatLocationNodeIndex,
  nodes: ChatNodeStore,
): ChatTurnProcessPresentation | undefined {
  const keys = locations.getTurn(turn)
  const control = keys
    .map(key => nodes.get(key) as ChatNode | undefined)
    .find((node): node is ChatNode<'turn-process'> => node?.kind === 'turn-process')
  if (control === undefined) return undefined

  const spec = control.data
  const location = control.location
  if (location.kind !== 'turn' && location.kind !== 'step') return undefined
  let openingHumanAnchor: number | undefined
  for (const key of keys) {
    const node = nodes.get(key) as ChatNode | undefined
    if (node !== undefined && isAtOrOutside(node, 'input')
      && (spec.controlAnchorSeq === location.turn.start?.seq || node.anchorSeq < spec.controlAnchorSeq)) {
      openingHumanAnchor = Math.max(openingHumanAnchor ?? node.anchorSeq, node.anchorSeq)
    }
  }

  let hasExternalProcess = false
  let hasNonReplyProcess = false
  let hasInterleavedInput = false
  let hasInterleavedUserInput = false
  for (const key of keys) {
    const node = nodes.get(key) as ChatNode | undefined
    if (node === undefined || !isVisibleChatNode(node) || node.kind === 'turn-process') continue
    if (isAtOrOutside(node, 'input')
      && (openingHumanAnchor === undefined || node.anchorSeq > openingHumanAnchor)) {
      hasInterleavedInput = true
      if (node.kind === 'user') hasInterleavedUserInput = true
    }
    if (isAtOrOutside(node, 'turn')
      || node.anchorSeq < spec.processStartSeq
      || (spec.answerAnchorSeq !== null && node.anchorSeq >= spec.answerAnchorSeq)) continue
    if (node.kind !== 'assistant-step' || spec.answerStep === null || node.data.step !== spec.answerStep) {
      hasExternalProcess = true
      // When every reply stays visible, another Step's reply folds only its reasoning.
      if (node.kind !== 'assistant-step'
        || node.data.blocks.some(block => block.kind === 'reasoning' && block.text.trim() !== '')) {
        hasNonReplyProcess = true
      }
    }
  }
  const answers = hasInterleavedUserInput ? interleavedAnswerSteps(keys, nodes, spec) : []
  let hasFoldableProcess = false
  for (const key of keys) {
    const node = nodes.get(key) as ChatNode | undefined
    if (node === undefined || !isVisibleChatNode(node) || node.kind === 'turn-process'
      || isAtOrOutside(node, 'turn')
      || node.anchorSeq < spec.processStartSeq
      || (spec.answerAnchorSeq !== null && node.anchorSeq >= spec.answerAnchorSeq)
      || (node.kind === 'assistant-step' && spec.answerStep !== null && node.data.step === spec.answerStep)) continue
    if (node.kind === 'assistant-step' && answers.includes(node.data.step)) {
      if (node.data.blocks.some(block => block.kind === 'reasoning' && block.text.trim() !== '')) hasFoldableProcess = true
    } else {
      hasFoldableProcess = true
    }
  }
  return {
    turn,
    spec,
    turnStarted: location.turn.start !== undefined,
    turnClosed: location.turn.status === 'closed',
    hasExternalProcess,
    hasNonReplyProcess,
    hasFoldableProcess,
    hasInterleavedInput,
    hasInterleavedUserInput,
    interleavedAnswerSteps: answers,
  }
}

/** Mutable projection of cross-Node process layout facts by Turn. */
export class ChatTurnProcessProjector {
  private presentations = new Map<number, ChatTurnProcessPresentation>()

  /**
   * Read the retained process presentation for a Node's Turn.
   * @param node - Current Chat Node.
   * @returns The Turn's process presentation, when present.
   */
  get(node: ChatNode | undefined): ChatTurnProcessPresentation | undefined {
    const turn = nodeTurn(node)
    return turn === undefined ? undefined : this.presentations.get(turn)
  }

  /**
   * Replace every projected Turn.
   * @param order - visible Chat Node order.
   * @param locations - current Chat Location index.
   * @param nodes - current Chat Node store.
   * @returns Turns whose process presentation changed.
   */
  replace(
    order: readonly string[],
    locations: ChatLocationNodeIndex,
    nodes: ChatNodeStore,
  ): ReadonlySet<number> {
    const turns = new Set<number>()
    for (const key of order) {
      const turn = nodeTurn(nodes.get(key) as ChatNode | undefined)
      if (turn !== undefined) turns.add(turn)
    }
    const changed = new Set<number>()
    for (const turn of new Set([...this.presentations.keys(), ...turns])) {
      if (this.set(turn, turns.has(turn) ? derivePresentation(turn, locations, nodes) : undefined)) {
        changed.add(turn)
      }
    }
    return changed
  }

  /**
   * Recompute selected Turns after incremental Node changes.
   * @param turns - affected Turn numbers.
   * @param locations - current Chat Location index.
   * @param nodes - current Chat Node store.
   * @returns Turns whose process presentation changed.
   */
  update(
    turns: ReadonlySet<number>,
    locations: ChatLocationNodeIndex,
    nodes: ChatNodeStore,
  ): ReadonlySet<number> {
    const changed = new Set<number>()
    for (const turn of turns) {
      if (this.set(turn, derivePresentation(turn, locations, nodes))) changed.add(turn)
    }
    return changed
  }

  private set(turn: number, next: ChatTurnProcessPresentation | undefined): boolean {
    const current = this.presentations.get(turn)
    if (samePresentation(current, next)) return false
    if (next === undefined) this.presentations.delete(turn)
    else this.presentations.set(turn, next)
    return true
  }
}
