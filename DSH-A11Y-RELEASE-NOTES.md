# DSH A11y 0.3.0-rc.4.a11y.3

Windows x64 release. The executable is unsigned and has no automatic-update feed or mandatory-update policy. The installer continues to contain only DSH A11y; plugins and the Signet service are downloaded separately from Plugins after confirmation.

## Changes

- DSH A11y has its own application ID, product name, icons, installer artwork and Desktop chrome. The underlying DSH package names and protocol identifiers remain unchanged for compatibility.
- New Web and Desktop profiles include the plugin catalog and start with both the generic and fork catalogs.
- DSH A11y removes product analytics and feedback-triggered session telemetry from its standard compositions. It retains the separate, adjustable **Upload session log when using the official model API** setting for the official DeepSeek API; when enabled, conversation content is included in those model requests for service improvement. Other model providers are unaffected.
- Plugin catalog versions can name immutable HTTPS archives with a displayed download size, exact byte length and SHA-256. The installer verifies those bytes before pnpm receives the archive and retains its HTTPS source and SHA-512 integrity in the lockfile.
- Plugins can publish feature readiness separately from Installed and Enabled. The Plugins page shows setup, starting, ready, indexing and failure states and refreshes when they change.
- Shared memory (Signet) 0.3.1 adds guided setup for a DSH A11y-managed Signet service on Windows x64. Setup shows the separate fork service size and SHA-256, downloads only after confirmation, uses a scoped credential stored through DSH, initializes a dedicated workspace, starts the service through a supervised foreground protocol, and reports ready only after an authenticated recall. The existing externally operated Signet configuration remains the legacy mode.
- Agent workspace history 0.3.0 guides source selection, distinguishes empty and unmatched history, offers to add the matching DSH workspace, and verifies a read-only transcript preview before reporting ready.
- The fork-owned installer is built with Inno Setup. The old 0.2.0 plugin Git pins and the earlier installer artifact remain unchanged.

## Installer

File: `dsh-a11y-0.3.0-rc.4.a11y.3-win-x64-unsigned.exe`

```text
696e9f54ec63cf37b737deba8d6137bcb5cae9b9d8188f3f1b60ef551dcbcee5  dsh-a11y-0.3.0-rc.4.a11y.3-win-x64-unsigned.exe
```

The installer is built from the unsigned Desktop payload by the fork-owned Inno Setup script in `apps/desktop/installer-inno`. Windows reports it as NotSigned. It does not contain plugin archives, Signet, or plugin dependency payloads.

## Qualification status

- DSH artifact build passed all 11 gates. The client aggregate typecheck failure found during packaging was fixed and the client aggregate typecheck then passed.
- Focused plugin-manager tests covered archive pin validation, verified download/tamper rejection, ready contribution lifetime and status display. The managed Signet adapter passes 42 tests and the guided workspace-history package passes 4 tests.
- The Windows packaging command completed with all 11 build gates passing and the post-package Office smoke succeeding. On Windows, the smoke now copies the packaged resources to a short temporary path before running the Python and LibreOffice checks, because those native loaders resolve directory junctions back to the long checkout path and still use `MAX_PATH`. The release payload itself is unchanged.
- The published Signet service was exercised on an isolated workspace: exact binary download/verification, no-start initialization, team-authenticated scope bootstrap, attached handshake, authenticated memory write and recall, graceful stop, and restart persistence were exercised at the component or earlier artifact level. The fully wired DSH setup path has been exercised only with fake transport and HTTP tests, not in the installed app.
- The new installer has not yet been tested in a fresh Windows account or VM. Its fresh-install onboarding, real archive installation from Discover, exact setup screen, service lifecycle under the actual DSH host, Windows UI Automation, NVDA, upgrade and uninstall checks remain unverified. No such acceptance is claimed.
- A packaged-app smoke used the generated payload with a disposable `DSH_HOME` (not the installer and not the real home). Discover showed Signet 0.3.0 with its exact 91,725-byte download size, and the archive installed and enabled. That release stayed at “Loading Signet memory settings…”, so it was replaced by the new immutable 0.3.1 archive. With the corrected client applied to that isolated installed copy, setup showed the exact service size/hash and reached **Local Signet memory is ready**. A forced app exit left no Signet process; relaunching resumed the same workspace and readiness. Keyboard activation of the enable switch stopped all Signet processes and re-enabling restored them without repeating setup. The a11y.3 installer includes the final component-phase label; it and the 0.3.1 archive itself have not been tested from a fresh install.
- A separate packaged-app smoke installed workspace history 0.3.0 from the fork catalog against synthetic data in an isolated `CODEX_HOME`. The guide detected the chosen source, showed one matched conversation, loaded the exact read-only transcript preview, and opened the **Codex Read-only** view. The source file hash was unchanged and that view had no editing controls. The real Codex history was not selected.
- The managed Signet controller was also exercised against the real downloaded fork executable with a disposable home and an in-memory credential store: it initialized the workspace, created the credential, started the supervised service, stored a unique synthetic memory through the plugin's `SignetClient.remember`, recalled it through `SignetClient.recall`, stopped, and cleaned up. This exercised the plugin controller path, not a model-authored tool call.

## Manual upgrade

Quit DSH A11y and run a newer installer. This draft has no automatic updates. `$DSH_HOME` data is retained across replacement and uninstall. Downloaded plugin/service files, credentials and memory live under `$DSH_HOME` and remain after uninstall; DSH A11y currently has no separate managed-memory deletion control.
