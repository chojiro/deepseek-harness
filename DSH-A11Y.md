# DSH A11y

DSH A11y is an unofficial, accessibility-focused fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). It is maintained in the [chojiro fork](https://github.com/chojiro/deepseek-harness). DeepSeek does not maintain, sponsor or endorse this fork.

## Download and install

The first release is Windows x64 only. Download the `dsh-a11y-...-win-x64-unsigned.exe` installer from the [fork's releases](https://github.com/chojiro/deepseek-harness/releases). The installer is per-user and does not need a separate Node.js, npm or Git installation.

This build is **unsigned**, so Windows SmartScreen may warn when you open it. Check the SHA-256 value from that release's `SHA256SUMS.txt` before running it. A successful install creates **DSH A11y** in the Start menu and installs under your user profile.

DSH A11y uses the same `$DSH_HOME` (by default `%USERPROFILE%\.dsh`) as other DSH installations, with its own Desktop profile. Close any other DSH host that is using that same home before launching DSH A11y. The installer and DSH A11y never run alongside another host against the same home.

## Plugins

New DSH A11y Web and Desktop profiles include **Discover** on the **Plugins** page. They start with the [generic catalog](https://chojiro.github.io/dsh-plugin-index/index.json) and the [fork catalog](https://chojiro.github.io/dsh-plugin-index/fork/index.json). Browsing does not install anything; each installation still asks you to confirm the exact package source.

- **Agent workspace history** shows selected, read-only Codex and DSH conversations in matching workspaces. Its guided setup detects Codex locations, lets you choose another folder, offers to add a matching DSH workspace, and verifies that a transcript can be opened before reporting ready. Installation alone does not start indexing.
- **Shared memory (Signet)**, version 0.3.1, has guided setup for a DSH A11y-managed Signet service on Windows x64. It shows the separate service download and asks before downloading it; no daemon URL or terminal is needed. The plugin starts and authenticates the local service, reports setup and availability separately from enablement, and stops it when disabled or when DSH exits. Memory writes proposed by the assistant are off by default and require confirmation when enabled. Earlier plugin versions require a Signet daemon that you install and operate yourself.

The 0.3.0 workspace-history and 0.3.1 Signet plugins are downloaded as versioned archives with their exact size and SHA-256 listed before installation. Their code and bundled dependencies are self-contained. Signet additionally downloads its separately versioned service only after you confirm setup. Earlier versions retain their pinned Git sources. DSH A11y needs neither npm nor Git installed for the archive installation route. Plugin updates are offered by the catalog UI after a new immutable version is published.

## Updates and removal

DSH A11y checks its signed update feed at `https://nicolingus.dk/dsh-a11y/stable.json`. Checking does not download or install anything. After DSH A11y shows an available version, downloading and installation each require confirmation. The update metadata is signed independently; the installer itself remains unsigned. The public [Downloads page](https://nicolingus.dk/dsh-a11y/downloads/) keeps the current installer and its SHA-256 available for manual installation.

The first updater-enabled build must be installed manually: releases before it do not contain this updater. After that, DSH A11y can install later releases in place. Every installer remains in its versioned release directory, so an explicitly signed rollback can return to an earlier version when needed. Rollback replaces application files only. Your `$DSH_HOME` sessions, credentials, plugins, and other data stay in place, but they are not restored to an earlier snapshot. A newer version may already have changed that data; a release whose data format has moved forward can therefore need a compatible app version or manual recovery. An authorized rollback is shown through the normal confirmation flow with this warning; older clients do not automatically downgrade merely because an older manifest was published.

The mandatory-update policy remains excluded. Updates can be downloaded manually from the Downloads page or installed through DSH A11y; both replace the application while retaining `$DSH_HOME`.

Uninstall **DSH A11y** from Windows Settings → Apps. The uninstaller removes the application files, shortcuts, owned command/protocol registrations and DSH A11y's Electron user-data cache, while leaving `$DSH_HOME` intact. The downloaded Signet service, plugin code, credentials and memory live under `$DSH_HOME` and are retained with the rest of its data. DSH A11y has no separate managed-memory deletion control yet; removing those files erases the managed store but does not erase copies already in a conversation or sent to a model provider.

## Privacy and accessibility

DSH A11y contains no general telemetry: its standard Web and Desktop profiles do not include the product-analytics or feedback-triggered session-telemetry collectors. It does not send usage statistics, and choosing Like or Dislike in a conversation does not upload that conversation.

DSH A11y does include one separate, DeepSeek-specific session feature. **Settings → General → Data management → Upload session log when using the official model API** controls it. While that setting is on, requests to the official DeepSeek API include the session log as an extra request field, so DeepSeek can receive the conversation content to improve its service. This is not general telemetry, does not apply to other model providers, and can be turned off in Settings. It is enabled by default. Model requests and features you explicitly use, including account sign-in where selected, continue to contact the services you configured. See this fork's release notes for a summary of changes.

The fork exists to improve accessibility, but that does not mean every part of upstream DSH is fully accessible. Report remaining barriers through [the fork's issue tracker](https://github.com/chojiro/deepseek-harness/issues) or privately through GitHub's security reporting for sensitive security matters.

## Build the unsigned installer

From a checkout of this fork on Windows with the upstream development prerequisites and Inno Setup 6, build the Desktop and bundled DSH payload at their shared `1.0.0` version:

```powershell
$env:DSH_DESKTOP_APP_ID = 'io.github.chojiro.dsha11y'
$env:DSH_DESKTOP_UNSIGNED = '1'
$env:DSH_CLIENT_TITLE = 'DSH A11y'
pnpm --dir apps/desktop run package:win:x64:unsigned -- --build-version 1.0.0
```

Then package that payload with the fork-owned installer:

```powershell
pwsh -NoProfile -File apps/desktop/installer-inno/build.ps1 -Version '1.0.0'
```

Pass the same version used by the Desktop packaging run. The script packages the existing Desktop `win-unpacked` payload with the fork-owned installer. It does not require signing credentials. The generated installer and its checksum are release artifacts, not committed source files.

To sign and publish that installer to the Pi, keep the update-signing private key outside the repository and run:

```powershell
pnpm exec tsx apps/desktop/scripts/a11y-feed.ts --installer 'apps/desktop/.desktop-build/targets/win-x64/inno-artifacts/dsh-a11y-1.0.0-win-x64-unsigned.exe' --version '1.0.0' --private-key "$env:LOCALAPPDATA\DSH-A11y\signing\update-ed25519.pem" --deploy
```

The script reads the current feed's sequence, signs the new manifest, stages the installer and landing page through `ssh pi` and `scp`, and replaces the mutable feed pointer last. It refuses to replace a feed that changed during publication and refuses to overwrite published installer bytes. For an authorized rollback, add `--rollback-from` with the comma-separated installed versions it applies to; the target version is still supplied with `--version`, and its retained installer path must exist on the Pi. Only for the initial pre-release cleanup, `--reset-sequence` starts the feed at 1. Never reset after any installed build has accepted a feed sequence: an installed app rejects a lower live sequence as a replay and shows Retry. If a reset happens accidentally, republish signed feeds until the live sequence is higher than the highest saved `a11y-update-sequence.json`; never edit a user's state file as a substitute. Never copy the private key to the Pi.

The main page describes the accessibility changes compared with DeepSeek Harness, shows only the latest version with links to `downloads/` and `release-notes/`, and includes the plugin and install guidance. The generated [Downloads page](https://nicolingus.dk/dsh-a11y/downloads/) holds the installer and checksum. Each feed points its `releaseNotesUrl` at the matching GitHub Release (`https://github.com/chojiro/deepseek-harness/releases/tag/dsh-v<version>`). The `release-notes/` page starts with the current version heading and an “Older releases on GitHub” link, then the GitHub-rendered release body. On load it also fetches GitHub's latest release and replaces the heading and notes, so a newer GitHub Release appears without regenerating or redeploying the site. `DSH_A11Y_PUBLIC_GITHUB_URL` in `apps/desktop/src/updates/a11y/config.ts` is the single repository-URL source. The generated [plugin guide](https://nicolingus.dk/dsh-a11y/plugins/) describes the two fork-supported plugins and links each to its own setup instructions. The [guides](https://nicolingus.dk/dsh-a11y/guides/) page lists plain-language help, starting with a screen-reader guide and explaining the Work details modes and Replies after collapse setting.

After committing and pushing a release, create its GitHub Release with the `dsh-v<version>` tag, the user-facing notes, and the installer attached. The GitHub Release is the only stored copy of the release notes. Do not commit a notes file or maintain a separate copy on `nicolingus.dk`; the site generator reads the GitHub Release body directly and the release-notes page refreshes from GitHub's latest release on load.

To change only page wording or styling, run the site-only command. It reads and verifies the current signed feed, fetches the matching GitHub Release notes, regenerates the home, downloads, release-notes, plugins and guides pages, and uploads those pages without changing the feed or its sequence:

```powershell
pnpm exec tsx apps/desktop/scripts/a11y-site-publish.ts --deploy
```

Publishing a new installer remains the release flow: `a11y-feed.ts` signs and publishes the new feed and regenerates the same pages from that new manifest. Both paths use the same page renderer, so download links and release metadata stay aligned.

## Licence

DSH A11y retains the upstream MIT licence and third-party notices. The upstream project's `LICENSE` and `THIRD_PARTY_NOTICES.md` remain applicable.
