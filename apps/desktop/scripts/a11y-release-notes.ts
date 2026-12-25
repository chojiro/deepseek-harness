/** Fetch the canonical GitHub Release notes for a DSH A11y version. */
import { DSH_A11Y_PUBLIC_GITHUB_URL, dshA11yReleaseTag } from '../src/updates/a11y/config.ts'

/**
 * Fetch GitHub's rendered release body for a version.
 * @param version - Exact DSH A11y release version.
 * @returns GitHub-rendered HTML for the release body.
 */
export async function fetchA11yReleaseNotesHtml(version: string): Promise<string> {
  const repository = new URL(DSH_A11Y_PUBLIC_GITHUB_URL).pathname.replace(/^\/+|\/+$/gu, '')
  const response = await fetch(
    `https://api.github.com/repos/${repository}/releases/tags/${encodeURIComponent(dshA11yReleaseTag(version))}`,
    { headers: { accept: 'application/vnd.github.html+json', 'user-agent': 'dsh-a11y-site' } },
  )
  if (!response.ok) throw new Error(`GitHub Release notes for ${version} are unavailable (${response.status}); publish the GitHub Release before refreshing the site`)
  const release = await response.json() as { body_html?: unknown }
  if (typeof release.body_html !== 'string') throw new Error(`GitHub Release notes for ${version} have no rendered body`)
  return release.body_html.trim()
}

/**
 * Remove the release's own title from the embedded body; the page supplies its own heading.
 * @param bodyHtml - GitHub-rendered release-body HTML.
 * @returns HTML ready for the What's new section.
 */
export function releaseNotesFragment(bodyHtml: string): string {
  return bodyHtml.replace(/^\s*<h1(?:\s[^>]*)?>[\s\S]*?<\/h1>\s*/iu, '')
}
