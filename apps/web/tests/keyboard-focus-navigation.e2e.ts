/** Web keyboard focus: session tree type-ahead, the list shortcut, and F6 section cycling. */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchWebScaffold, seedSession, watchConsole, type WebScaffold } from './scaffold.ts'

const seed = fileURLToPath(new URL('../../../snapshots/web/seeded-history/session.v3.jsonl', import.meta.url))
const titles = ['Alpha plan', 'Nvidia build', 'Notes review', 'Nova draft'] as const
const titleKeys: ReadonlyMap<string, string> = new Map(titles.map((title, index) => [title, `session:keyboard-focus-${index}`]))

/** Wait for the polled assertion with enough time for the sidebar expansion timer. */
async function poll<T>(read: () => T | Promise<T>): Promise<void> {
  await expect.poll(read, { timeout: 10_000, interval: 50 }).toBeTruthy()
}

function sessionRow(page: Page, title: string) {
  const key = titleKeys.get(title)
  if (key === undefined) throw new Error(`unknown fixture title: ${title}`)
  return page.locator(`[data-tree-key="${key}"]`)
}

async function active(page: Page): Promise<{ section: string | null; role: string | null; text: string }> {
  return await page.evaluate(() => {
    const element = document.activeElement
    return {
      section: element?.closest('[data-focus-section]')?.getAttribute('data-focus-section') ?? null,
      role: element?.getAttribute('role') ?? null,
      text: element?.textContent ?? '',
    }
  })
}

describe('web e2e: keyboard focus navigation', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ developerTools: false })
    const fixture = await readFile(seed, 'utf8')
    for (const [index, title] of titles.entries()) {
      await seedSession(scaffold, fixture.replaceAll('Use the read tool twice', title), `keyboard-focus-${index}`)
    }
    browser = await chromium.launch()
    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 1000 } })
    await context.addInitScript(() => { Object.defineProperty(navigator, 'platform', { value: 'Win32' }) })
    page = await context.newPage()
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    const group = page.getByRole('treeitem').first()
    await group.waitFor({ timeout: 30_000 })
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click()
    await page.locator('[data-tree-key="session:keyboard-focus-1"]').click()
    await page.locator('[data-tree-key="session:keyboard-focus-1"][aria-selected="true"]').waitFor()
    await page.locator('[data-composer-input][contenteditable="true"]').waitFor()
    await sessionRow(page, 'Nvidia build').waitFor({ timeout: 15_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('lists both keyboard additions in the shortcut reference', async () => {
    await page.keyboard.press('Control+Slash')
    const reference = page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true })
    await reference.waitFor()
    await reference.getByText('Focus session list', { exact: true }).waitFor()
    await reference.getByText('Move focus between sections', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await reference.waitFor({ state: 'hidden' })
  })

  it('moves through the session tree by typed label prefix without opening another Session', async () => {
    await sessionRow(page, 'Alpha plan').focus()
    await page.keyboard.type('nv', { delay: 20 })
    await poll(async () => (await active(page)).text.includes('Nvidia build'))
    expect((await active(page)).role).toBe('treeitem')
    expect(await page.locator('[data-conversation-session="keyboard-focus-1"]').count()).toBe(1)
  })

  it('focuses the active session row and expands a collapsed sidebar', async () => {
    const composer = page.locator('[data-composer-input][contenteditable="true"]')
    await composer.focus()
    await page.keyboard.press('Control+Shift+E')
    await poll(async () => (await active(page)).role === 'treeitem')
    expect((await active(page)).text).toContain('Nvidia build')

    await page.keyboard.press('Control+Alt+B')
    await poll(async () => await page.locator('[data-focus-section="sidebar"]').count() === 0)
    await composer.focus()
    await page.keyboard.press('Control+Shift+E')
    await poll(async () => await page.locator('[data-focus-section="sidebar"]').count() === 1)
    await poll(async () => (await active(page)).role === 'treeitem')
    expect((await active(page)).text).toContain('Nvidia build')
  })

  it('cycles F6 and Shift+F6 across shown sections and skips hidden panels', async () => {
    const composer = page.locator('[data-composer-input][contenteditable="true"]')
    const row = sessionRow(page, 'Nvidia build')
    await row.focus()
    await page.keyboard.press('F6')
    await poll(async () => (await active(page)).section === 'main')
    const mainFocus = await page.evaluateHandle(() => document.activeElement)

    await page.keyboard.press('F6')
    await poll(async () => (await active(page)).section === 'sidebar')
    expect((await active(page)).role).toBe('treeitem')
    expect((await active(page)).text).toContain('Nvidia build')
    await page.keyboard.press('Shift+F6')
    await poll(async () => (await active(page)).section === 'main')
    expect(await mainFocus.evaluate(element => element === document.activeElement)).toBe(true)

    // Choosing another Session moves the tree's roving Tab stop; F6 enters at that new current row.
    await sessionRow(page, 'Alpha plan').click()
    await poll(async () => await page.locator('[data-conversation-session="keyboard-focus-0"]').count() === 1)
    await page.keyboard.press('F6')
    await poll(async () => (await active(page)).section === 'sidebar')
    expect(await sessionRow(page, 'Alpha plan').evaluate(element => element === document.activeElement)).toBe(true)
    await page.keyboard.press('F6')
    await poll(async () => (await active(page)).section === 'main')

    await page.keyboard.press('Control+Shift+B')
    await poll(async () => await page.locator('[data-focus-section="rightbar"]').count() === 1)
    await poll(async () => (await active(page)).section === 'rightbar')
    await page.keyboard.press('F6')
    await poll(async () => (await active(page)).section === 'sidebar')
    expect((await active(page)).text).toContain('Alpha plan')
    await page.keyboard.press('F6')
    await poll(async () => (await active(page)).section === 'main')
    await page.keyboard.press('F6')
    await poll(async () => (await active(page)).section === 'rightbar')

    await page.keyboard.press('Control+Shift+B')
    await poll(async () => await page.locator('[data-focus-section="rightbar"]').count() === 0)
    await composer.focus()
    await page.keyboard.press('F6')
    await poll(async () => (await active(page)).section === 'sidebar')

    await page.keyboard.press('Control+Alt+B')
    await poll(async () => await page.locator('[data-focus-section="sidebar"]').count() === 0)
    await composer.focus()
    await page.keyboard.press('F6')
    expect(await composer.evaluate(element => element === document.activeElement)).toBe(true)
    await page.keyboard.press('Shift+F6')
    expect(await composer.evaluate(element => element === document.activeElement)).toBe(true)
  })

  it('reports no console warnings or page errors', () => {
    expect(tripwire.warnings).toEqual([])
    expect(tripwire.pageErrors).toEqual([])
  })
})
