# DSH A11y 1.0.1

The first Windows release of DSH A11y, an unofficial build of DeepSeek Harness with accessibility changes.

## Accessibility

- Conversation-list items have screen-reader names and expose their selection state. The context menu applies to the focused item, and selection follows keyboard focus.
- User and assistant messages use headings.
- Changes to an external conversation source are announced.

## Updates

- DSH A11y can check for a newer version, download it after you confirm, and install it after a second confirmation. Update metadata is signed, and the installer is verified before it runs.
- **Settings → General → Version and updates** shows the current version, any available update, and the same Update button as the sidebar.

## Plugins

- The catalogue includes Agent workspace history and Shared memory (Signet), with guided setup for both. The Plugins page shows setup progress and whether a plugin is ready to use.
- Plugin downloads are checked against the size and SHA-256 shown before installation.

## Privacy

- General product analytics and feedback-triggered session telemetry are removed.
- The existing **Upload session log when using the official model API** setting remains. It is on by default; when enabled, the session log, including conversation content, is included in requests to the official DeepSeek API. Other model providers are unaffected. You can turn the setting off in Settings.

## Notes

- Windows x64 only. The installer is unsigned, so Windows may show a warning.
- DSH A11y is an independent fork. DeepSeek does not maintain, sponsor, or endorse it.
