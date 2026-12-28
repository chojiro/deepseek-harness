/** Static, accessible pages for the DSH A11y download site and its optional plugins. */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import type { DshA11yUpdatePayload } from '../src/updates/a11y/manifest.ts'
import { DSH_A11Y_PUBLIC_GITHUB_URL, DSH_A11Y_UPDATE_PATH } from '../src/updates/a11y/config.ts'

const UPSTREAM = 'https://github.com/deepseek-ai/deepseek-harness'
const ROOT = DSH_A11Y_UPDATE_PATH
const DOWNLOADS = `${ROOT}downloads/`
const PLUGINS = `${ROOT}plugins/`
const GUIDES = `${ROOT}guides/`
const FEED = `${ROOT}stable.json`
const RELEASE_NOTES = `${ROOT}release-notes/`
const RELEASES = `${DSH_A11Y_PUBLIC_GITHUB_URL}/releases`
const LATEST_RELEASE_API = `https://api.github.com/repos/${new URL(DSH_A11Y_PUBLIC_GITHUB_URL).pathname.replace(/^\/+|\/+$/gu, '')}/releases/latest`

/** Shared visual rules. The pages work without scripts and follow the Windows light/dark preference. */
export const A11Y_SITE_CSS = `
:root {
  color-scheme: light dark;
  --page: #f5f8f4;
  --panel: #ffffff;
  --ink: #17221b;
  --muted: #506057;
  --accent: #0c603b;
  --accent-ink: #ffffff;
  --line: #c8d5cc;
  --focus: #a64000;
  font: 18px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #0e1711;
    --panel: #17241b;
    --ink: #f0f7f2;
    --muted: #b8c8bd;
    --accent: #a9e8c2;
    --accent-ink: #102117;
    --line: #3e5446;
    --focus: #ffd37a;
  }
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--page); color: var(--ink); }
a { color: var(--accent); text-underline-offset: .17em; }
a:hover { text-decoration-thickness: .14em; }
a:focus-visible { outline: 3px solid var(--focus); outline-offset: 3px; }
.wrap { width: min(100% - 2rem, 54rem); margin-inline: auto; }
.site-header { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem 2rem; padding-block: 1.4rem; }
.brand { color: var(--ink); font-weight: 800; text-decoration: none; font-size: 1.1rem; }
nav ul { display: flex; flex-wrap: wrap; gap: .4rem 1.25rem; list-style: none; padding: 0; margin: 0; }
nav a { display: inline-block; padding-block: .4rem; font-weight: 650; }
main { padding-block: 2.5rem 4rem; }
.eyebrow { color: var(--muted); font-size: .86rem; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; }
h1, h2, h3 { line-height: 1.2; text-wrap: balance; }
h1 { max-width: 16ch; font-size: clamp(2.7rem, 8vw, 5.2rem); margin: .15em 0 .25em; letter-spacing: -.035em; }
h2 { margin-top: 2.5rem; font-size: clamp(1.45rem, 3vw, 2rem); }
h3 { margin: 0 0 .35rem; font-size: 1.15rem; }
.lede { max-width: 39ch; margin: .3rem 0 1.5rem; font-size: clamp(1.25rem, 2.8vw, 1.55rem); line-height: 1.45; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem 1.25rem; margin-block: 1.8rem; }
.button { display: inline-flex; min-height: 48px; align-items: center; border-radius: .45rem; padding: .65rem 1.15rem; background: var(--accent); color: var(--accent-ink); font-weight: 750; text-decoration: none; }
.button:hover { filter: brightness(1.08); }
.button.secondary { background: transparent; color: var(--ink); border: 1px solid var(--line); }
.release-notes { margin-top: .75rem; }
.release-notes h2 { margin-top: 1.6rem; font-size: 1.3rem; }
.meta { color: var(--muted); font-size: .93rem; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin-top: 1rem; }
.card { border: 1px solid var(--line); border-radius: .65rem; background: var(--panel); padding: 1.15rem; }
.card h2 { margin: 0 0 .35rem; font-size: 1.2rem; }
.card p { margin: .25rem 0 0; }
.card > :last-child { margin-bottom: 0; }
.steps { padding-left: 1.35rem; }
.steps li { margin: .7rem 0; padding-left: .25rem; }
.notice { border-left: .3rem solid var(--accent); padding-left: 1rem; color: var(--muted); }
details { margin-top: 2.5rem; border-top: 1px solid var(--line); padding-top: .8rem; }
summary { cursor: pointer; font-weight: 650; min-height: 44px; }
code { overflow-wrap: anywhere; font-size: .9em; }
.back { display: inline-block; margin-bottom: 1.1rem; }
.plugin-list { list-style: none; padding: 0; display: grid; gap: 1rem; }
.plugin-list li { border: 1px solid var(--line); border-radius: .65rem; padding: 1.15rem; background: var(--panel); }
.plugin-list h2 { margin: 0 0 .3rem; font-size: 1.35rem; }
.plugin-list p { margin: 0; }
.site-footer { border-top: 1px solid var(--line); padding-block: 1.5rem 2.5rem; color: var(--muted); font-size: .9rem; }
.site-footer p { margin: .4rem 0; }
@media (max-width: 42rem) { .grid { grid-template-columns: 1fr; } main { padding-top: 1.5rem; } }
`

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function frame(title: string, description: string, body: string, githubUrl: string | undefined): string {
  const source = githubUrl === undefined
    ? ''
    : `<p><a href="${escapeHtml(githubUrl)}">DSH A11y on GitHub</a></p>`
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="description" content="${escapeHtml(description)}">
    <title>${escapeHtml(title)}</title>
    <link rel="stylesheet" href="${ROOT}site.css">
  </head>
  <body>
    <header class="site-header wrap">
      <a class="brand" href="${ROOT}">DSH A11y</a>
      <nav aria-label="Main navigation">
        <ul>
          <li><a href="${ROOT}">Home</a></li>
          <li><a href="${DOWNLOADS}">Downloads</a></li>
          <li><a href="${RELEASE_NOTES}">Release notes</a></li>
          <li><a href="${PLUGINS}">Plugins</a></li>
          <li><a href="${GUIDES}">Guides</a></li>
        </ul>
      </nav>
    </header>
    ${body}
    <footer class="site-footer wrap">
      <p>DSH A11y is an independent, accessibility-focused edition of DeepSeek Harness for Windows.</p>
      ${source}
      <p><a href="${UPSTREAM}">DeepSeek Harness on GitHub</a></p>
    </footer>
  </body>
</html>
`
}

/**
 * Render the main DSH A11y site: what differs from DeepSeek Harness, the latest
 * version links, plugin guidance and install steps.
 * @param payload - Signed release information.
 * @param githubUrl - Public DSH A11y repository.
 * @returns A complete static page.
 */
export function renderA11yHome(payload: DshA11yUpdatePayload, githubUrl: string | undefined): string {
  const body = `<main class="wrap">
      <p class="eyebrow">DeepSeek Harness for Windows</p>
      <h1>DSH A11y</h1>
      <section aria-labelledby="about">
        <h2 id="about">What this is</h2>
        <p>DeepSeek Harness is an app for working with AI agents. DSH A11y is an unofficial Windows build of DeepSeek Harness with accessibility changes.</p>
        <p>Compared with the original, the conversation list exposes item names and selection state to screen readers, user and assistant messages use headings, and keyboard focus follows the selected conversation-list item. DSH A11y also includes its own installer, signed updater and plugin setup.</p>
        <p>DeepSeek does not maintain, sponsor or endorse this fork.</p>
      </section>
      <section aria-labelledby="latest">
        <h2 id="latest">Latest version</h2>
        <p><strong>${escapeHtml(payload.version)}</strong> for Windows x64</p>
        <p><a href="${DOWNLOADS}">Downloads</a> · <a href="${RELEASE_NOTES}">Release notes</a></p>
      </section>
      <section aria-labelledby="plugins">
        <h2 id="plugins">Plugins</h2>
        <p>The catalogue includes Agent workspace history and Shared memory (Signet). See the <a href="${PLUGINS}">plugin guide</a> for what each plugin does and how to set it up.</p>
      </section>
      <section aria-labelledby="install">
        <h2 id="install">Install in three steps</h2>
        <ol class="steps">
          <li>Open <a href="${DOWNLOADS}">Downloads</a> and get the Windows installer.</li>
          <li>Open the downloaded file. This build is not signed, so Windows may show a warning. Only continue if you downloaded it from the DSH A11y Downloads page.</li>
          <li>Follow the installer, then open DSH A11y from the Start menu. It installs for your user account and needs no administrator account.</li>
        </ol>
      </section>
    </main>`
  return frame('DSH A11y', 'DSH A11y is a Windows build of DeepSeek Harness with accessibility changes.', body, githubUrl)
}

/**
 * Render the downloads page for the currently offered release.
 * @param payload - Signed release information.
 * @param githubUrl - Public DSH A11y repository.
 * @returns A complete static page.
 */
export function renderA11yDownloads(payload: DshA11yUpdatePayload, githubUrl: string | undefined): string {
  const artifact = payload.artifacts.find(item => item.platform === 'win32' && item.architecture === 'x64') ?? payload.artifacts[0]
  if (artifact === undefined) throw new Error('a downloads page needs a Windows artifact')
  const rollback = payload.action === 'rollback'
  const releaseNotesUrl = payload.releaseNotesUrl
  const size = Math.round(artifact.size / 1_000_000)
  const body = `<main class="wrap">
      <p class="eyebrow">DSH A11y for Windows</p>
      <h1>Downloads</h1>
      ${rollback ? `<p class="notice">Restore version ${escapeHtml(payload.version)} if the newer version caused a problem. Your conversations and settings stay in place.</p>` : ''}
      <p class="meta">Version ${escapeHtml(payload.version)} for Windows x64 · ${size} MB</p>
      <div class="actions">
        <a class="button" href="${escapeHtml(artifact.url)}" download>Download version ${escapeHtml(payload.version)} for Windows</a>
        <a class="button secondary" href="${RELEASE_NOTES}">Release notes for ${escapeHtml(payload.version)}</a>
      </div>
      <p class="notice">This installer is unsigned. Windows may show a warning. Only continue if you downloaded it from this page.</p>
      <details>
        <summary>Technical details and checksum</summary>
        <p>Installer: <code>${escapeHtml(artifact.url.split('/').pop() ?? '')}</code><br>Size: ${artifact.size.toLocaleString('en-US')} bytes<br>SHA-256: <code>${escapeHtml(artifact.sha256)}</code></p>
        <p><a href="${FEED}">Update information</a> · <a href="${escapeHtml(releaseNotesUrl)}">Release notes on GitHub</a></p>
      </details>
    </main>`
  const title = rollback ? `Restore DSH A11y version ${payload.version}` : 'Downloads — DSH A11y'
  return frame(title, 'Download DSH A11y for Windows.', body, githubUrl)
}

/**
 * Render the latest release notes page. Its initial content is server-rendered from GitHub,
 * and the script refreshes it from GitHub's latest release when the page opens.
 * @param payload - Version and GitHub Release URL for the release currently in the feed.
 * @param releaseNotesHtml - GitHub-rendered release body with its repeated title removed.
 * @param githubUrl - Public DSH A11y repository.
 * @returns A complete static page with live latest-release refresh.
 */
export function renderA11yReleaseNotes(
  payload: Pick<DshA11yUpdatePayload, 'version' | 'releaseNotesUrl'>,
  releaseNotesHtml: string,
  githubUrl: string | undefined,
): string {
  const body = `<main class="wrap">
      <h1 id="release-heading">DSH A11y ${escapeHtml(payload.version)} release notes</h1>
      <p class="release-older"><a href="${RELEASES}">Older releases on GitHub</a></p>
      <div id="release-notes" class="release-notes">${releaseNotesHtml}</div>
      <p class="meta"><a id="release-link" href="${escapeHtml(payload.releaseNotesUrl)}">View this release on GitHub</a></p>
      <p id="release-status" class="meta" role="status" aria-live="polite"></p>
      <script>
      (() => {
        const heading = document.getElementById('release-heading')
        const notes = document.getElementById('release-notes')
        const link = document.getElementById('release-link')
        const status = document.getElementById('release-status')
        fetch('${LATEST_RELEASE_API}', {
          headers: { Accept: 'application/vnd.github.html+json' },
          cache: 'no-store',
        }).then((response) => {
          if (!response.ok) throw new Error(String(response.status))
          return response.json()
        }).then((release) => {
          const name = (release.name || 'DSH A11y ' + String(release.tag_name || '').replace(/^dsh-v/u, '')).trim()
          const parsed = new DOMParser().parseFromString(release.body_html || '', 'text/html')
          const first = parsed.body.firstElementChild
          if (first && first.tagName === 'H1') first.remove()
          heading.textContent = name + ' release notes'
          notes.replaceChildren(...Array.from(parsed.body.childNodes, (node) => document.importNode(node, true)))
          if (release.html_url) link.href = release.html_url
        }).catch(() => {
          status.textContent = 'Could not refresh from GitHub. Showing the release notes from this page.'
        })
      })()
      </script>
    </main>`
  return frame(`DSH A11y ${payload.version} release notes`,
    `Release notes for DSH A11y ${payload.version}.`, body, githubUrl)
}


const PLUGIN_INSTALL = `<section aria-labelledby="install-plugin">
        <h2 id="install-plugin">How to add a plugin</h2>
        <ol class="steps">
          <li>Open <strong>Plugins</strong> in the left sidebar of DSH A11y.</li>
          <li>Choose <strong>Discover</strong>. The plugins listed above are ready to find there.</li>
          <li>Find the plugin you want, choose <strong>Install</strong>, and confirm the source shown by DSH A11y.</li>
          <li>Open its settings with <strong>Configure</strong> if it needs a little setup. Most plugins are switched on when installed; use their switch on the Plugins page if not.</li>
        </ol>
      </section>`

/**
 * Render the plugin index. Each plugin name is a heading link to its guide.
 * @param githubUrl - Optional public DSH A11y repository URL.
 * @returns A complete static page.
 */
export function renderA11yPlugins(githubUrl: string | undefined): string {
  const body = `<main class="wrap">
      <p class="eyebrow">Add-ons for DSH A11y</p>
      <h1>Plugins</h1>
      <p class="lede">Extra features you can add from inside the app. Install only the ones that are useful to you.</p>
      <ul class="plugin-list">
        <li>
          <h2><a href="${PLUGINS}workspace-history/">Agent workspace history</a></h2>
          <p>Find earlier Codex conversations beside the matching workspace. It is read-only, so your existing Codex history is left alone.</p>
        </li>
        <li>
          <h2><a href="${PLUGINS}signet-memory/">Shared memory (Signet)</a></h2>
          <p>Save useful facts and preferences locally and let DSH A11y remember them in later conversations.</p>
        </li>
      </ul>
      ${PLUGIN_INSTALL}
    </main>`
  return frame('Plugins — DSH A11y', 'Optional plugins for DSH A11y.', body, githubUrl)
}

/**
 * Render the guides index: a short explanation and linked guide headings.
 * @param githubUrl - Public DSH A11y repository.
 * @returns A complete static page.
 */
export function renderA11yGuides(githubUrl: string | undefined): string {
  const body = `<main class="wrap">
      <h1>Guides</h1>
      <p class="lede">Short explanations of how DSH A11y behaves and how to change it.</p>
      <ul class="plugin-list">
        <li>
          <h2><a href="${GUIDES}screen-reader-basics/">Using DSH A11y with a screen reader</a></h2>
          <p>How message headings and working-step buttons work, and where to change what is shown.</p>
        </li>
        <li>
          <h2><a href="${GUIDES}work-details/">Work details</a></h2>
          <p>What the Compact, Standard, Detailed and Verbose choices show, and which is the default.</p>
        </li>
        <li>
          <h2><a href="${GUIDES}replies-after-collapse/">Replies after collapse</a></h2>
          <p>How to find this setting, what the default choice means, and when it applies.</p>
        </li>
      </ul>
    </main>`
  return frame('Guides — DSH A11y', 'Short guides to DSH A11y settings and ways of working.', body, githubUrl)
}

/**
 * Render a general guide to moving through a conversation with a screen reader.
 * @param githubUrl - Public DSH A11y repository.
 * @returns A complete static page.
 */
export function renderScreenReaderGuide(githubUrl: string | undefined): string {
  const body = `<main class="wrap">
      <a class="back" href="${GUIDES}">Back to all guides</a>
      <h1>Using DSH A11y with a screen reader</h1>
      <p class="lede">How messages and working steps are announced, and where to change what is shown.</p>
      <section aria-labelledby="messages">
        <h2 id="messages">Moving between messages</h2>
        <p>Each user message and each visible assistant reply has a heading. These headings are not shown on screen; a screen reader announces them as “User message” and “Assistant message”. Use your screen reader's heading navigation to move between messages.</p>
        <p>Reasoning and tool calls do not have message headings. This keeps heading navigation to messages you wrote and replies you can read.</p>
      </section>
      <section aria-labelledby="working-steps">
        <h2 id="working-steps">Opening working steps</h2>
        <p>DSH A11y groups working steps such as reasoning, searches and tool calls. Each group has a button that summarizes what happened, for example “Analysis completed” or “Called tools, read files, searched code, etc.” Your screen reader announces whether the button is collapsed or expanded. Press Enter or Space to open or close that group.</p>
        <p>After an answer is finished, a “Completed” button may hide its working steps. Open it to show them again.</p>
      </section>
      <section aria-labelledby="settings">
        <h2 id="settings">Settings that change what is visible</h2>
        <p>Open <strong>Settings → General</strong> and look for <strong>Work details</strong> and <strong>Replies after collapse</strong>.</p>
        <ul>
          <li><a href="${GUIDES}work-details/">Work details</a> controls how much of the working steps are shown.</li>
          <li><a href="${GUIDES}replies-after-collapse/">Replies after collapse</a> controls whether every assistant reply stays visible when a finished answer's working steps are collapsed.</li>
        </ul>
      </section>
      <section aria-labelledby="defaults">
        <h2 id="defaults">Default choices</h2>
        <p>On DSH A11y Desktop, <strong>Work details</strong> starts on <strong>Standard</strong> and <strong>Replies after collapse</strong> starts on <strong>All replies</strong>. With these defaults, a finished answer starts with its working steps collapsed, while every assistant reply stays visible.</p>
        <p>If an earlier reply is hidden under <strong>Final answer only</strong>, expand <strong>Completed</strong> to make it available again.</p>
      </section>
    </main>`
  return frame('Using DSH A11y with a screen reader — guides',
    'How message headings, working-step buttons and their settings work with a screen reader.', body, githubUrl)
}

/**
 * Render the guide for the Work details display modes.
 * @param githubUrl - Public DSH A11y repository.
 * @returns A complete static page.
 */
export function renderWorkDetailsGuide(githubUrl: string | undefined): string {
  const body = `<main class="wrap">
      <a class="back" href="${GUIDES}">Back to all guides</a>
      <h1>Work details</h1>
      <p class="lede">Choose how much detail DSH A11y shows for the steps the assistant takes before and alongside its reply.</p>
      <section aria-labelledby="find-it">
        <h2 id="find-it">Where to find it</h2>
        <p>Open <strong>Settings → General</strong> and find <strong>Work details</strong>.</p>
      </section>
      <section aria-labelledby="modes">
        <h2 id="modes">What the modes mean</h2>
        <h3>Compact</h3>
        <p>Each group of working steps has a short summary button. Its contents start collapsed, and reasoning previews are hidden. This shows the least detail.</p>
        <h3>Standard</h3>
        <p>Group buttons include live detail while the assistant works. Their contents start collapsed. A reasoning preview shows its first line. This is the default for DSH A11y Desktop.</p>
        <h3>Detailed</h3>
        <p>While the assistant is working, the groups of steps are shown directly instead of behind group buttons. When the answer is finished, the group buttons come back and their contents start collapsed. A reasoning preview shows its first line.</p>
        <h3>Verbose</h3>
        <p>Working steps are not put behind group buttons. A finished answer stays open with its working-step rows visible. Individual reasoning and tool details still start collapsed and are opened separately. There is no <strong>Completed</strong> button for collapsing the steps, and <strong>Replies after collapse</strong> is hidden because nothing is collapsed.</p>
      </section>
      <section aria-labelledby="when">
        <h2 id="when">When a finished answer collapses</h2>
        <p>The separate <strong>Collapse work details</strong> setting controls when an answer collapses. <strong>On completion</strong> (the default) collapses it as soon as the answer finishes. <strong>On next message</strong> waits until you send your next message.</p>
      </section>
      <section aria-labelledby="unchanged">
        <h2 id="unchanged">What these choices do not change</h2>
        <p>Changing Work details only changes what is shown; the conversation itself is unchanged.</p>
      </section>
    </main>`
  return frame('Work details — DSH A11y guides',
    'What the Work details modes show and which one is the default.', body, githubUrl)
}

/**
 * Render the guide for which Assistant replies stay visible after collapse.
 * @param githubUrl - Public DSH A11y repository.
 * @returns A complete static page.
 */
export function renderRepliesAfterCollapseGuide(githubUrl: string | undefined): string {
  const body = `<main class="wrap">
      <a class="back" href="${GUIDES}">Back to all guides</a>
      <h1>Replies after collapse</h1>
      <p class="lede">Choose which assistant replies stay visible after DSH A11y collapses the working steps of a finished answer.</p>
      <section aria-labelledby="find-it">
        <h2 id="find-it">Where to find it</h2>
        <p>Open <strong>Settings → General</strong> and find <strong>Replies after collapse</strong>.</p>
      </section>
      <section aria-labelledby="all-replies">
        <h2 id="all-replies">All replies (the default)</h2>
        <p>All assistant replies stay visible. The <strong>Completed</strong> button hides only the working steps, such as reasoning and tool calls.</p>
        <p>This is what DSH A11y uses when you have not changed the setting. Screen readers can use heading navigation to move between every visible assistant reply: each one has an <strong>Assistant message</strong> heading that is announced by the screen reader.</p>
      </section>
      <section aria-labelledby="final-answer">
        <h2 id="final-answer">Final answer only</h2>
        <p>Earlier assistant replies are hidden together with the working steps. Only the final answer stays visible.</p>
        <p>This makes the conversation shorter, but screen-reader heading navigation skips those hidden replies. To read an earlier reply, expand <strong>Completed</strong>; the reply and its heading become available again.</p>
      </section>
      <section aria-labelledby="saved">
        <h2 id="saved">Does it stay set?</h2>
        <p>Yes. DSH A11y remembers your choice until you change it again.</p>
      </section>
      <section aria-labelledby="work-details">
        <h2 id="work-details">How Work details affects it</h2>
        <p>This setting applies when <a href="${GUIDES}work-details/">Work details</a> is set to Compact, Standard or Detailed. Those modes can collapse the working steps of a finished answer.</p>
        <p>With Work details set to Verbose, working steps are never collapsed. This setting is hidden and has no effect; all replies stay visible.</p>
      </section>
    </main>`
  return frame('Replies after collapse — DSH A11y guides',
    'How the Replies after collapse setting works and what its default means.', body, githubUrl)
}

function pluginPage(title: string, description: string, guide: string, githubUrl: string | undefined): string {
  return frame(`${title} — DSH A11y plugins`, description, `<main class="wrap">
      <a class="back" href="${PLUGINS}">Back to all plugins</a>
      <p class="eyebrow">Plugin for DSH A11y</p>
      <h1>${escapeHtml(title)}</h1>
      <p class="lede">${escapeHtml(description)}</p>
      ${guide}
    </main>`, githubUrl)
}

/** Render the guide for the read-only Codex workspace-history plugin. */
export function renderWorkspaceHistory(githubUrl: string | undefined): string {
  return pluginPage('Agent workspace history',
    'See earlier Codex conversations beside the matching workspace in DSH A11y.',
    `<section aria-labelledby="what">
        <h2 id="what">What it does</h2>
        <p>This plugin adds a read-only view of Codex conversations that are already saved on your PC. When a folder is a DSH workspace, matching conversations appear with that workspace. DSH A11y can also search them for you if you turn that on. It does not change your Codex files or start another assistant.</p>
      </section>
      <section aria-labelledby="setup">
        <h2 id="setup">Turn it on and set it up</h2>
        <ol class="steps">
          <li>Open <strong>Plugins</strong> in the left sidebar of DSH A11y and choose <strong>Discover</strong>.</li>
          <li>Find <strong>Agent workspace history</strong>, choose <strong>Install</strong>, and confirm the source shown.</li>
          <li>Open its settings with <strong>Configure</strong>. DSH A11y suggests the folder where Codex keeps your conversations. Check that it is the right folder, or choose another one.</li>
          <li>If a conversation's folder is not a workspace yet, choose <strong>Add as DSH workspace</strong>. The conversation then has somewhere to appear.</li>
          <li>DSH A11y opens a short read-only preview when it finds a conversation. Once you can see that preview, the plugin is <strong>Ready</strong>.</li>
        </ol>
      </section>
      <section aria-labelledby="use">
        <h2 id="use">How to use it</h2>
        <ul>
          <li>Open the matching workspace. Earlier Codex conversations appear beside your DSH conversations; open one to read it. The view is labelled <strong>Codex Read-only</strong>.</li>
          <li>To let DSH refer to those conversations while answering, open the plugin's settings and turn on <strong>Let DSH search previous conversations</strong>. It is off when you first set up the plugin.</li>
          <li>The settings can also include DeepSeek history as a separate source. Codex and DeepSeek are switched on independently.</li>
        </ul>
      </section>
      <section aria-labelledby="privacy">
        <h2 id="privacy">Your files stay yours</h2>
        <p>The plugin only reads the Codex files you choose. It does not edit them and does not upload them. Conversations appear only when their folder is one of your DSH workspaces. Turn the plugin off from <strong>Plugins</strong> whenever you want; your Codex files are left untouched.</p>
      </section>
      <section aria-labelledby="trouble">
        <h2 id="trouble">If nothing appears</h2>
        <ul>
          <li><strong>No Codex conversations found:</strong> choose the folder that actually contains your Codex conversations.</li>
          <li><strong>No matching workspace:</strong> use <strong>Add as DSH workspace</strong> for the folder shown.</li>
          <li><strong>The preview did not open:</strong> choose <strong>Retry</strong>, or choose another folder.</li>
        </ul>
      </section>`, githubUrl)
}

/** Render the guide for the managed local Signet memory plugin. */
export function renderSignetMemory(githubUrl: string | undefined): string {
  return pluginPage('Shared memory (Signet)',
    'Give DSH A11y a local memory for useful facts and preferences across conversations.',
    `<section aria-labelledby="what">
        <h2 id="what">What it does</h2>
        <p>DSH A11y can remember facts you choose to save, such as a preferred writing style or a decision you made earlier, and bring them up when they are relevant. The memories are stored on this PC. The plugin can set up and look after the small local memory service for you.</p>
      </section>
      <section aria-labelledby="setup">
        <h2 id="setup">Turn it on and set it up</h2>
        <ol class="steps">
          <li>Open <strong>Plugins</strong> in the left sidebar and choose <strong>Discover</strong>.</li>
          <li>Find <strong>Shared memory (Signet)</strong>, choose <strong>Install</strong>, and confirm the source shown.</li>
          <li>Open its settings with <strong>Configure</strong>. Under <strong>Local Signet memory</strong>, choose <strong>Set up</strong>. DSH A11y shows what it will download and how large it is before asking you to continue.</li>
          <li>Wait for the status to say <strong>Ready</strong>. DSH A11y downloads the local service, makes a workspace for it, and checks that it works. You do not need to find a server address or install anything by hand.</li>
        </ol>
      </section>
      <section aria-labelledby="use">
        <h2 id="use">How to use it</h2>
        <ul>
          <li>To let DSH A11y bring relevant memories into later answers, open the settings and turn on automatic recall. It is off at first.</li>
          <li>To save a new memory, turn on <strong>Allow memory writes</strong> in the plugin settings. Then ask in a normal chat, for example: “Remember that I prefer short answers.” DSH A11y asks you to approve the memory before it is saved.</li>
          <li>To change a saved fact, ask DSH A11y to replace it. Replacing a memory also asks for approval.</li>
        </ul>
      </section>
      <section aria-labelledby="privacy">
        <h2 id="privacy">What happens to your memory</h2>
        <p>The memory service runs while DSH A11y is open and stops when you quit. Saved memories remain on this PC for next time. When DSH A11y recalls a memory for a conversation, the memory text can be sent to the model provider you chose for that conversation. Only save things you are comfortable using that way.</p>
      </section>
      <p class="notice">The automatically managed setup is available on Windows 64-bit. If you already run your own Signet service, the settings page also offers an older option to connect to it.</p>`, githubUrl)
}

/** One generated file in the DSH A11y site. */
export interface A11ySiteFile {
  /** Path relative to the site root. */
  readonly path: string
  readonly content: string
}

/**
 * Render every static file in the site from one manifest.
 * @param payload - verified signed update payload that owns the download links.
 * @param releaseNotesHtml - GitHub-rendered release notes for the signed version.
 * @param githubUrl - public repository URL, when one is configured.
 * @returns every generated site file in installation order.
 */
export function renderA11ySiteFiles(
  payload: DshA11yUpdatePayload,
  releaseNotesHtml: string,
  githubUrl: string | undefined,
): A11ySiteFile[] {
  return [
    { path: 'index.html', content: renderA11yHome(payload, githubUrl) },
    { path: 'site.css', content: A11Y_SITE_CSS },
    { path: 'downloads/index.html', content: renderA11yDownloads(payload, githubUrl) },
    { path: 'guides/index.html', content: renderA11yGuides(githubUrl) },
    { path: 'guides/screen-reader-basics/index.html', content: renderScreenReaderGuide(githubUrl) },
    { path: 'guides/work-details/index.html', content: renderWorkDetailsGuide(githubUrl) },
    { path: 'guides/replies-after-collapse/index.html', content: renderRepliesAfterCollapseGuide(githubUrl) },
    { path: 'release-notes/index.html', content: renderA11yReleaseNotes(payload, releaseNotesHtml, githubUrl) },
    { path: 'plugins/index.html', content: renderA11yPlugins(githubUrl) },
    { path: 'plugins/workspace-history/index.html', content: renderWorkspaceHistory(githubUrl) },
    { path: 'plugins/signet-memory/index.html', content: renderSignetMemory(githubUrl) },
  ]
}

/**
 * Write the complete generated site into a staging directory.
 * @param directory - local staging directory.
 * @param payload - verified signed update payload.
 * @param releaseNotesHtml - GitHub-rendered release notes.
 * @param githubUrl - public repository URL, when one is configured.
 * @returns the files written, for the same manifest to drive installation.
 */
export async function writeA11ySite(
  directory: string,
  payload: DshA11yUpdatePayload,
  releaseNotesHtml: string,
  githubUrl: string | undefined,
): Promise<A11ySiteFile[]> {
  const files = renderA11ySiteFiles(payload, releaseNotesHtml, githubUrl)
  for (const file of files) {
    const destination = join(directory, file.path)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, file.content)
  }
  return files
}

/**
 * Build the shell commands that install the generated site files from `$stage` into `$root`.
 * @param files - generated files whose paths are fixed by the site manifest.
 * @returns sudo install commands for every parent directory and file.
 */
export function a11ySiteInstallCommands(files: readonly A11ySiteFile[]): string {
  const directories = [...new Set(files.map(file => posix.dirname(file.path)).filter(directory => directory !== '.'))]
  return [
    ...directories.map(directory =>
      `sudo install -d -o www-data -g www-data -m 0755 "$root/${directory}"`),
    ...files.map(file =>
      `sudo install -o www-data -g www-data -m 0644 "$stage/${file.path}" "$root/${file.path}"`),
  ].join('\n')
}
