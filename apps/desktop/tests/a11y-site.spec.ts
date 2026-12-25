import { describe, expect, it } from 'vitest'
import type { DshA11yUpdatePayload } from '../src/updates/a11y/manifest.ts'
import { renderA11yHome, renderA11yPlugins, renderSignetMemory, renderWorkspaceHistory } from '../scripts/a11y-site.ts'

const payload: DshA11yUpdatePayload = {
  sequence: 2,
  action: 'update',
  version: '1.0.1',
  publishedAt: '2026-12-25T18:00:00.000Z',
  releaseNotesUrl: 'https://github.com/chojiro/deepseek-harness/releases/tag/dsh-v1.0.1',
  artifacts: [{
    platform: 'win32',
    architecture: 'x64',
    installer: 'inno-setup',
    url: 'https://nicolingus.dk/dsh-a11y/releases/1.0.0/dsh-a11y-1.0.0-win-x64-unsigned.exe',
    size: 369322002,
    sha256: 'a'.repeat(64),
  }],
}

describe('DSH A11y public pages', () => {
  it('leads with the download and hides checksum detail behind an optional disclosure', () => {
    const page = renderA11yHome(payload, undefined)
    expect(page).toContain('<h1>DSH A11y</h1>')
    expect(page).toContain('Download for Windows')
    expect(page).toContain('Download the Windows installer')
    expect(page).toContain('Version 1.0.1')
    expect(page).toContain('https://github.com/chojiro/deepseek-harness/releases/tag/dsh-v1.0.1')
    expect(page).not.toContain('Updates without surprises')
    expect(page).toContain('<details>')
    expect(page).not.toContain('DSH A11y on GitHub')
    expect(page).toContain('DeepSeek Harness on GitHub')
  })

  it('includes the GitHub link only when a public repository URL is supplied', () => {
    expect(renderA11yHome(payload, 'https://github.com/chojiro/deepseek-harness'))
      .toContain('DSH A11y on GitHub')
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
    const page = renderA11yHome(changed, undefined)
    expect(page).toContain('https://nicolingus.dk/dsh-a11y/releases/2.4.0/new-installer.exe')
    expect(page).not.toContain('/releases/1.0.0/')
    expect(page).toContain('Version 2.4.0')
  })
})
