import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import type { DshA11yUpdatePayload } from '../src/updates/a11y/manifest.ts'
import { releaseNotesFragment } from '../scripts/a11y-release-notes.ts'
import {
  renderA11yDownloads,
  renderA11yHome,
  renderA11yPlugins,
  renderA11yReleaseNotes,
  renderSignetMemory,
  renderWorkspaceHistory,
} from '../scripts/a11y-site.ts'

const payload: DshA11yUpdatePayload = {
  sequence: 1,
  action: 'update',
  version: '1.0.1',
  publishedAt: '2026-12-25T18:00:00.000Z',
  releaseNotesUrl: 'https://github.com/chojiro/deepseek-harness/releases/tag/dsh-v1.0.1',
  artifacts: [{
    platform: 'win32',
    architecture: 'x64',
    installer: 'inno-setup',
    url: 'https://nicolingus.dk/dsh-a11y/releases/1.0.1/dsh-a11y-1.0.1-win-x64-unsigned.exe',
    size: 369319851,
    sha256: 'a'.repeat(64),
  }],
}

describe('DSH A11y public pages', () => {
  it('explains the fork and links the latest version without embedding the download', () => {
    const page = renderA11yHome(payload, undefined)
    expect(page).toContain('<h1>DSH A11y</h1>')
    expect(page).toContain('<h2 id="about">What this is</h2>')
    expect(page).toContain('DeepSeek Harness is an app for working with AI agents.')
    expect(page).toContain('Compared with the original')
    expect(page).toContain('screen readers')
    expect(page).toContain('signed updater')
    expect(page).toContain('<h2 id="latest">Latest version</h2>')
    expect(page).toContain('<strong>1.0.1</strong> for Windows x64')
    expect(page).toContain('href="/dsh-a11y/downloads/"')
    expect(page).toContain('href="/dsh-a11y/release-notes/"')
    expect(page).toContain('<h2 id="install">Install in three steps</h2>')
    expect(page).toContain('<h2 id="plugins">Plugins</h2>')
    expect(page).not.toContain(payload.artifacts[0]!.url)
    expect(page).not.toContain('A familiar tool')
    expect(page).not.toContain('made easier')
    expect(page).not.toContain('smoother')
    expect(page).not.toContain('Easier to follow')
    expect(page).not.toContain('Your work stays')
    expect(page).not.toContain('Extras when you want them')
    expect(page).not.toContain('Updates without surprises')
    expect(page).not.toContain('DSH A11y on GitHub')
    expect(page).toContain('DeepSeek Harness on GitHub')
  })

  it('puts the latest installer and checksum on the Downloads page', () => {
    const page = renderA11yDownloads(payload, undefined)
    expect(page).toContain('<h1>Downloads</h1>')
    expect(page).toContain('Download version 1.0.1 for Windows')
    expect(page).toContain('Version 1.0.1 for Windows x64')
    expect(page).toContain(payload.artifacts[0]!.url)
    expect(page).toContain(payload.artifacts[0]!.sha256)
    expect(page).toContain('Release notes for 1.0.1')
    expect(page).toContain('<details>')
  })

  it('includes the GitHub link only when a public repository URL is supplied', () => {
    expect(renderA11yHome(payload, 'https://github.com/chojiro/deepseek-harness'))
      .toContain('DSH A11y on GitHub')
  })

  it('puts the latest version heading and older-releases link before release notes', () => {
    const notes = '<h2>Changes</h2><p>Settings now shows the available version.</p>'
    const page = renderA11yReleaseNotes(payload, notes, 'https://github.com/chojiro/deepseek-harness')
    const heading = page.indexOf('<h1 id="release-heading">DSH A11y 1.0.1 release notes</h1>')
    const older = page.indexOf('<a href="https://github.com/chojiro/deepseek-harness/releases">Older releases on GitHub</a>')
    const body = page.indexOf(notes)
    expect(heading).toBeGreaterThan(-1)
    expect(older).toBeGreaterThan(heading)
    expect(body).toBeGreaterThan(older)
    expect(page).toContain('https://api.github.com/repos/chojiro/deepseek-harness/releases/latest')
    expect(page).toContain("cache: 'no-store'")
    expect(page).not.toContain('A familiar tool')
    expect(page).not.toContain('Updates without surprises')
  })

  it('removes only GitHub’s repeated release title from the notes body', () => {
    expect(releaseNotesFragment('<h1>DSH A11y 1.0.1</h1><h2>Changes</h2><p>Done.</p>'))
      .toBe('<h2>Changes</h2><p>Done.</p>')
  })

  it('replaces the initial notes with GitHub’s latest release when the page opens', async () => {
    const page = renderA11yReleaseNotes(payload, '<p>Current snapshot.</p>', undefined)
    const dom = new JSDOM(page, {
      runScripts: 'dangerously',
      beforeParse(window) {
        window.fetch = async () => new Response(JSON.stringify({
          name: 'DSH A11y 2.0.0',
          tag_name: 'dsh-v2.0.0',
          html_url: 'https://github.com/chojiro/deepseek-harness/releases/tag/dsh-v2.0.0',
          body_html: '<h1>DSH A11y 2.0.0</h1><h2>Changes</h2><p>Fresh notes.</p>',
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      },
    })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(dom.window.document.getElementById('release-heading')?.textContent)
      .toBe('DSH A11y 2.0.0 release notes')
    expect(dom.window.document.getElementById('release-notes')?.textContent).toContain('Fresh notes.')
    expect(dom.window.document.getElementById('release-link')?.getAttribute('href'))
      .toContain('/releases/tag/dsh-v2.0.0')
    dom.window.close()
  })

  it('links each plugin heading to its own guide', () => {
    const page = renderA11yPlugins(undefined)
    expect(page).toContain('<h2><a href="/dsh-a11y/plugins/workspace-history/">Agent workspace history</a></h2>')
    expect(page).toContain('<h2><a href="/dsh-a11y/plugins/signet-memory/">Shared memory (Signet)</a></h2>')
    expect(page).toContain('The plugins listed above are ready to find there.')
    expect(page).not.toContain('The plugins below are ready to find there.')
    const workspace = renderWorkspaceHistory(undefined)
    const signet = renderSignetMemory(undefined)
    expect(workspace).toContain('Let DSH search previous conversations')
    expect(signet).toContain('Allow memory writes')
    expect(workspace).not.toContain('How to add a plugin')
    expect(signet).not.toContain('How to add a plugin')
  })

  it('uses the signed artifact URL as the source for current download links', () => {
    const changed: DshA11yUpdatePayload = {
      ...payload,
      version: '2.4.0',
      releaseNotesUrl: 'https://github.com/chojiro/deepseek-harness/releases/tag/dsh-v2.4.0',
      artifacts: [{ ...payload.artifacts[0]!, url: 'https://nicolingus.dk/dsh-a11y/releases/2.4.0/new-installer.exe' }],
    }
    const page = renderA11yDownloads(changed, undefined)
    expect(page).toContain('https://nicolingus.dk/dsh-a11y/releases/2.4.0/new-installer.exe')
    expect(page).not.toContain(payload.artifacts[0]!.url)
    expect(page).toContain('Version 2.4.0')
  })
})
