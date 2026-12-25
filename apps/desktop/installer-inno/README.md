# DSH A11y installer

This directory contains the fork-owned Windows installer. It packages the existing `win-unpacked` Desktop payload; it does not rebuild the application or use the upstream NSIS wizard.

Install Inno Setup 6 on the build machine, build the Desktop payload, then run the installer build with the same version used for that payload:

```powershell
pwsh -NoProfile -File apps/desktop/installer-inno/build.ps1 -Version '1.0.0'
```

The script stages the payload under a short directory on the system drive because Inno Setup 6.7 cannot read some deep runtime paths from the checked-out workspace. It removes that staging directory after compilation and writes `SHA256SUMS.txt` beside the installer under `apps/desktop/.desktop-build/targets/win-x64/inno-artifacts`. The version is required so the application version, installer filename, update manifest, and download page cannot drift.

The installer installs per-user under `%LOCALAPPDATA%\Programs\DSH A11y`, validates the destination, creates Start-menu and optional desktop shortcuts, and registers an uninstall entry. Its wizard uses fork-generated artwork, follows the Windows light/dark preference, and includes all eight upstream installer languages. It is unsigned. Uninstall removes owned `dsh://` and CLI PATH registrations and the Electron user-data cache while leaving `$DSH_HOME` untouched. See the release notes for qualification limits.

DSH A11y starts this installer in a dedicated update mode after the in-app confirmation and task drain. That mode waits for the old application process, installs silently in place without restarting Windows, and relaunches the application with `--updated`. The mode is internal; manual installs use the normal interactive wizard. An explicitly signed rollback uses the same handoff after warning that application files, not `$DSH_HOME` data, are being restored.
