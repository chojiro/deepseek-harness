/** Fixed DSH A11y update identity and public trust anchor. */

/** Product identifier embedded by the fork-owned Windows packaging path. */
export const DSH_A11Y_APP_ID = 'io.github.chojiro.dsha11y'

/** Public site that owns the update pointer and immutable release files. */
export const DSH_A11Y_UPDATE_ORIGIN = 'https://nicolingus.dk'

/** Public path containing the signed pointer and versioned installer directories. */
export const DSH_A11Y_UPDATE_PATH = '/dsh-a11y/'

/** Mutable feed location read by installed DSH A11y builds. */
export const DSH_A11Y_FEED_URL = `${DSH_A11Y_UPDATE_ORIGIN}${DSH_A11Y_UPDATE_PATH}stable.json`

/** Base64-encoded DER SubjectPublicKeyInfo used to verify every update payload. */
export const DSH_A11Y_UPDATE_PUBLIC_KEY = 'MCowBQYDK2VwAyEAPVpOF8UDE0vKKRwWITb9MWWEJsa6CDehvyh006/kJJQ='

/** Public DSH A11y repository. */
export const DSH_A11Y_PUBLIC_GITHUB_URL = 'https://github.com/chojiro/deepseek-harness'

/**
 * GitHub Release notes for one DSH A11y version.
 * @param version - Exact application version.
 * @returns The GitHub Release page that owns that version's notes and assets.
 */
export function dshA11yReleaseNotesUrl(version: string): string {
  return `${DSH_A11Y_PUBLIC_GITHUB_URL}/releases/tag/${dshA11yReleaseTag(version)}`
}

/**
 * GitHub Release tag for one DSH A11y version.
 * @param version - Exact application version.
 * @returns Tag used by the release-notes API and page URL.
 */
export function dshA11yReleaseTag(version: string): string {
  return `dsh-v${version}`
}
