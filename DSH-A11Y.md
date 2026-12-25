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

DSH A11y has **no automatic updates** in this release. Its normal update feed and mandatory-update policy are not included. To move to a newer release, quit DSH A11y, verify the newer installer against its published SHA-256 value, and run it. This replaces the application while retaining `$DSH_HOME`.

Uninstall **DSH A11y** from Windows Settings → Apps. The uninstaller removes the application files, shortcuts, owned command/protocol registrations and DSH A11y's Electron user-data cache, while leaving `$DSH_HOME` intact. The downloaded Signet service, plugin code, credentials and memory live under `$DSH_HOME` and are retained with the rest of its data. DSH A11y has no separate managed-memory deletion control yet; removing those files erases the managed store but does not erase copies already in a conversation or sent to a model provider.

## Privacy and accessibility

DSH A11y contains no general telemetry: its standard Web and Desktop profiles do not include the product-analytics or feedback-triggered session-telemetry collectors. It does not send usage statistics, and choosing Like or Dislike in a conversation does not upload that conversation.

DSH A11y does include one separate, DeepSeek-specific session feature. **Settings → General → Data management → Upload session log when using the official model API** controls it. While that setting is on, requests to the official DeepSeek API include the session log as an extra request field, so DeepSeek can receive the conversation content to improve its service. This is not general telemetry, does not apply to other model providers, and can be turned off in Settings. It is enabled by default. Model requests and features you explicitly use, including account sign-in where selected, continue to contact the services you configured. See this fork's release notes for the exact build and verification scope.

The fork exists to improve accessibility, but that does not mean every part of upstream DSH is fully accessible. Report remaining barriers through [the fork's issue tracker](https://github.com/chojiro/deepseek-harness/issues) or privately through GitHub's security reporting for sensitive security matters.

## Build the unsigned installer

From a checkout of this fork on Windows with the upstream development prerequisites and Inno Setup 6:

```powershell
$env:DSH_DESKTOP_APP_ID = 'io.github.chojiro.dsha11y'
$env:DSH_DESKTOP_UNSIGNED = '1'
$env:DSH_CLIENT_TITLE = 'DSH A11y'
pwsh -NoProfile -File apps/desktop/installer-inno/build.ps1
```

The script packages the existing Desktop `win-unpacked` payload with the fork-owned installer. It does not modify the updater or require signing credentials. The generated installer and its checksum are release artifacts, not committed source files.

## Licence

DSH A11y retains the upstream MIT licence and third-party notices. The upstream project's `LICENSE` and `THIRD_PARTY_NOTICES.md` remain applicable.
