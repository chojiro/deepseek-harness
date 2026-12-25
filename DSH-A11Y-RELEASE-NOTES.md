# DSH A11y 1.0.1

Windows x64 release. DSH A11y checks its signed update feed, downloads only after confirmation, and hands the verified installer to the fork-owned silent Inno Setup update path. This is the first updater-enabled build, so older installations need this one manual replacement. The executable is still unsigned and the mandatory-update policy remains excluded. The installer contains only DSH A11y; plugins and the Signet service are downloaded separately from Plugins after confirmation.

## Changes

- DSH A11y has its own application ID, product name, icons, installer artwork and Desktop chrome. The underlying DSH package names and protocol identifiers remain unchanged for compatibility.
- DSH A11y now checks the signed static feed at `https://nicolingus.dk/dsh-a11y/stable.json`. The manifest pins release version, platform, byte length, SHA-256, feed sequence, and update or rollback intent under an Ed25519 signature. Checks do not install; download and installation remain separate confirmed actions. An explicitly signed rollback must name the installed versions it applies to and cannot be replayed after a newer feed sequence. The [Downloads page](https://nicolingus.dk/dsh-a11y/downloads/) retains versioned installers and their SHA-256 values.
- The Inno Setup installer accepts an update-only handoff that waits for the previous application process, replaces files in place without a Windows restart, and relaunches with `--updated`. The existing active-task check and graceful Host shutdown execute before that handoff. Rollback uses the same path after a warning that application files, not `$DSH_HOME` data, are being restored.
- New Web and Desktop profiles include the plugin catalog and start with both the generic and fork catalogs.
- DSH A11y removes product analytics and feedback-triggered session telemetry from its standard compositions. It retains the separate, adjustable **Upload session log when using the official model API** setting for the official DeepSeek API; when enabled, conversation content is included in those model requests for service improvement. Other model providers are unaffected.
- Plugin catalog versions can name immutable HTTPS archives with a displayed download size, exact byte length and SHA-256. The installer verifies those bytes before pnpm receives the archive and retains its HTTPS source and SHA-512 integrity in the lockfile.
- Plugins can publish feature readiness separately from Installed and Enabled. The Plugins page shows setup, starting, ready, indexing and failure states and refreshes when they change.
- Shared memory (Signet) 0.3.1 adds guided setup for a DSH A11y-managed Signet service on Windows x64. Setup shows the separate fork service size and SHA-256, downloads only after confirmation, uses a scoped credential stored through DSH, initializes a dedicated workspace, starts the service through a supervised foreground protocol, and reports ready only after an authenticated recall. The existing externally operated Signet configuration remains the legacy mode.
- Agent workspace history 0.3.0 guides source selection, distinguishes empty and unmatched history, offers to add the matching DSH workspace, and verifies a read-only transcript preview before reporting ready.
- The fork-owned installer is built with Inno Setup. The old 0.2.0 plugin Git pins and the earlier installer artifact remain unchanged.

## Installer

File: `dsh-a11y-1.0.1-win-x64-unsigned.exe`

```text
06eeed8c40bbce900367cec12d70aeeb75df3f2eb8f90c6308e5fc48f9355bca  dsh-a11y-1.0.1-win-x64-unsigned.exe
```

Size: 369,319,851 bytes. The installer is built from the unsigned Desktop payload by the fork-owned Inno Setup script in `apps/desktop/installer-inno`. Windows reports it as NotSigned. It does not contain plugin archives, Signet, or plugin dependency payloads. The desktop shell and its bundled DSH runtime both report 1.0.1. The published page and signed feed match this size and SHA-256.

## Qualification status

- The 1.0.1 Desktop packaging run passed all 11 build gates and its post-package Office smoke. Settings → General → Version and updates now shows the available version and contains the same Update button as the sidebar. Focused updater tests cover signed-feed rejection, semver and rollback policy, sequence replay, verified download, stale-copy refusal, and installer arguments.
- Focused plugin-manager tests covered archive pin validation, verified download/tamper rejection, ready contribution lifetime and status display. The managed Signet adapter passes 42 tests and the guided workspace-history package passes 4 tests.
- The Windows packaging command completed with all 11 build gates passing and the post-package Office smoke succeeding. On Windows, the smoke now copies the packaged resources to a short temporary path before running the Python and LibreOffice checks, because those native loaders resolve directory junctions back to the long checkout path and still use `MAX_PATH`. The release payload itself is unchanged.
- The published Signet service was exercised on an isolated workspace: exact binary download/verification, no-start initialization, team-authenticated scope bootstrap, attached handshake, authenticated memory write and recall, graceful stop, and restart persistence were exercised at the component level. The project owner separately reports that the installer installs, unpacks the expected application payload, registers each plugin when enabled, shows its setup screen, and uninstalls.
- A packaged-app smoke used the generated payload with a disposable `DSH_HOME` (not the installer and not the real home). Discover showed Signet 0.3.1 with its exact 91,899-byte download size; the archive installed, enabled, downloaded the pinned service, initialized it and reached **Local Signet memory is ready**. A forced app exit left no Signet process; relaunching resumed the same workspace and readiness. Keyboard activation of the enable switch stopped all Signet processes and re-enabling restored them without repeating setup.
- A separate packaged-app smoke installed workspace history 0.3.0 from the fork catalog against synthetic data in an isolated `CODEX_HOME`. The guide detected the chosen source, showed one matched conversation, loaded the exact read-only transcript preview, and opened the **Codex Read-only** view. The source file hash was unchanged and that view had no editing controls. The real Codex history was not selected.
- The managed Signet controller was also exercised against the real downloaded fork executable with a disposable home and an in-memory credential store: it initialized the workspace, created the credential, started the supervised service, stored a unique synthetic memory through the plugin's `SignetClient.remember`, recalled it through `SignetClient.recall`, stopped, and cleaned up. This exercised the plugin controller path, not a model-authored tool call.

## Manual upgrade

Use the sidebar Update button to move from 1.0.0 to 1.0.1. Releases before the updater-enabled builds do not contain the updater and must be installed manually once. `$DSH_HOME` data is retained across replacement and uninstall. Downloaded plugin/service files, credentials and memory live under `$DSH_HOME` and remain after uninstall; DSH A11y currently has no separate managed-memory deletion control.
