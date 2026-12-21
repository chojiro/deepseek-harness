/** System-input approval timeout and CUA approvalTimeoutMs config schema tests. */
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { SessionId } from '@deepseek-ai/dsh-session'
import UserQuestions, { UserQuestionError, type AskUserQuestionAnswer } from '@deepseek-ai/dsh-user-questions'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { CuaConfig } from '../src/index.ts'
import { SystemInputControl } from '../src/system-input.ts'
import { systemInputControlPrompt } from '../src/system-input-locales.ts'

describe('CuaConfig.approvalTimeoutMs', () => {
  it('defaults to 30 seconds and accepts a positive duration or false', () => {
    expect(CuaConfig({}).approvalTimeoutMs).toBe(30_000)
    expect(CuaConfig({ approvalTimeoutMs: 15_000 }).approvalTimeoutMs).toBe(15_000)
    expect(CuaConfig({ approvalTimeoutMs: false }).approvalTimeoutMs).toBe(false)
    for (const invalid of [0, -1, 1.5, 2_147_483_648, '30000', true]) {
      expect(() => CuaConfig({ approvalTimeoutMs: invalid } as Record<string, unknown>)).toThrow()
    }
  })
})

async function inputFixture(id: string) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(UserQuestions)
  const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>(id) })
  const answer = vi.fn<() => Promise<AskUserQuestionAnswer>>()
  ctx.on('user-questions/request', answer)
  return { ctx, agent, answer }
}

it('asks again after a system input approval times out without caching a denial', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(UserQuestions)
  const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>('cua-system-input-timeout') })
  const answer = vi.fn<() => Promise<AskUserQuestionAnswer>>()
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce({ answers: [{ id: 'cua-system-input', selected: ['Allow for this session'] }] })
  ctx.on('user-questions/request', answer)
  const granted = vi.fn()
  const control = new SystemInputControl(ctx, true, 30_000, granted)
  const prepare = () => control.resolve(agent, true).prepare!(new AbortController().signal)
  vi.useFakeTimers()
  try {
    const rejection = expect(prepare()).rejects.toMatchObject({
      name: 'NativeError',
      code: 'SYSTEM_INPUT_APPROVAL_TIMED_OUT',
    })
    await vi.advanceTimersByTimeAsync(30_000)
    await rejection
  } finally {
    vi.useRealTimers()
  }
  expect(granted).not.toHaveBeenCalled()
  await expect(prepare()).resolves.toBeUndefined()
  expect(answer).toHaveBeenCalledTimes(2)
  expect(granted).toHaveBeenCalledOnce()
  expect(control.resolve(agent, true).prepare).toBeUndefined()
})

it.each([
  { label: 'Deny', answer: { answers: [{ id: 'cua-system-input', selected: ['Deny'] }] } },
  { label: 'malformed', answer: { answers: [{ id: 'cua-system-input', selected: ['Allow for this session', 'Deny'] }] } },
])('does not establish the session-wide grant on a $label system-input response', async ({ label, answer }) => {
  const f = await inputFixture(`cua-system-input-negative-${label}`)
  f.answer.mockResolvedValueOnce(answer)
  const granted = vi.fn()
  const control = new SystemInputControl(f.ctx, true, undefined, granted)
  await expect(control.resolve(f.agent, true).prepare!(new AbortController().signal))
    .rejects.toMatchObject({ name: 'NativeError', code: 'SYSTEM_INPUT_DENIED' })
  expect(granted).not.toHaveBeenCalled()
  expect(f.answer).toHaveBeenCalledOnce()
})

it('does not establish the session-wide grant on cancellation, timeout, or an aborted signal', async () => {
  const cancelled = await inputFixture('cua-system-input-cancel')
  cancelled.answer.mockRejectedValueOnce(new UserQuestionError('dismissed', 'ASK_CANCELLED'))
  const cancelledGrant = vi.fn()
  const cancelledControl = new SystemInputControl(cancelled.ctx, true, undefined, cancelledGrant)
  await expect(cancelledControl.resolve(cancelled.agent, true).prepare!(new AbortController().signal))
    .rejects.toMatchObject({ code: 'SYSTEM_INPUT_APPROVAL_CANCELLED' })
  expect(cancelledGrant).not.toHaveBeenCalled()
  const aborted = new AbortController()
  aborted.abort()
  await expect(cancelledControl.resolve(cancelled.agent, true).prepare!(aborted.signal)).rejects.toThrow()
  expect(cancelledGrant).not.toHaveBeenCalled()
  const timedOut = await inputFixture('cua-system-input-timeout-callback')
  timedOut.answer.mockImplementationOnce(() => new Promise(() => {}))
  const timedOutGrant = vi.fn()
  const timedOutControl = new SystemInputControl(timedOut.ctx, true, 10, timedOutGrant)
  vi.useFakeTimers()
  try {
    const rejected = expect(timedOutControl.resolve(timedOut.agent, true).prepare!(new AbortController().signal))
      .rejects.toMatchObject({ code: 'SYSTEM_INPUT_APPROVAL_TIMED_OUT' })
    await vi.advanceTimersByTimeAsync(10)
    await rejected
  } finally { vi.useRealTimers() }
  expect(timedOutGrant).not.toHaveBeenCalled()
})

it('does not call the session-grant callback when system-input approval is disabled', async () => {
  const f = await inputFixture('cua-system-input-disabled')
  const granted = vi.fn()
  const control = new SystemInputControl(f.ctx, false, undefined, granted)
  const route = control.resolve(f.agent, true)
  expect(route.useSystemInput).toBe(true)
  expect(route.prepare).toBeUndefined()
  expect(granted).not.toHaveBeenCalled()
  expect(f.answer).not.toHaveBeenCalled()
})

it('does not cache system input when the session-grant write fails and retries the prompt', async () => {
  const f = await inputFixture('cua-system-input-write-failure')
  f.answer.mockResolvedValue({ answers: [{ id: 'cua-system-input', selected: ['Allow for this session'] }] })
  const granted = vi.fn().mockRejectedValueOnce(new Error('grant write failed')).mockResolvedValueOnce(undefined)
  const control = new SystemInputControl(f.ctx, true, undefined, granted)
  await expect(control.resolve(f.agent, true).prepare!(new AbortController().signal)).rejects.toThrow('grant write failed')
  await expect(control.resolve(f.agent, true).prepare!(new AbortController().signal)).resolves.toBeUndefined()
  expect(f.answer).toHaveBeenCalledTimes(2)
  expect(granted).toHaveBeenCalledTimes(2)
})

it('waits for the session-grant callback before resolving system-input preparation', async () => {
  const f = await inputFixture('cua-system-input-grant-gate')
  f.answer.mockResolvedValue({ answers: [{ id: 'cua-system-input', selected: ['Allow for this session'] }] })
  const gate = Promise.withResolvers<undefined>()
  const granted = vi.fn(() => gate.promise)
  const control = new SystemInputControl(f.ctx, true, undefined, granted)
  let settled = false
  const prepared = control.resolve(f.agent, true).prepare!(new AbortController().signal).then(() => { settled = true })
  await vi.waitFor(() => { expect(granted).toHaveBeenCalledOnce() })
  await Promise.resolve()
  expect(settled).toBe(false)
  gate.resolve(undefined)
  await prepared
  expect(settled).toBe(true)
})

it('describes the separate system-input and persistent application-access lifetimes', () => {
  expect(systemInputControlPrompt.question.en).toContain('applications')
  expect(systemInputControlPrompt.detail.en).toContain('live session')
  expect(systemInputControlPrompt.detail.en).toContain('stored with the conversation')
  expect(systemInputControlPrompt.detail.en).toContain('explicitly denied')
  expect(systemInputControlPrompt.detail.en).toContain('revoked')
})
