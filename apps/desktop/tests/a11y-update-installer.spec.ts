import { describe, expect, it } from 'vitest'
import { dirname } from 'node:path'
import { a11yInstallerArguments } from '../src/updates/a11y/installer.ts'

describe('DSH A11y installer handoff', () => {
  it('uses the Inno Setup update contract instead of NSIS switches', () => {
    const args = a11yInstallerArguments({
      installerPath: 'C:/Temp/update.exe',
      executablePath: 'C:/Apps/DSH A11y/DSH A11y.exe',
      waitingPid: 4242,
      logPath: 'C:/Logs/dsh-a11y-update-install.log',
    })
    expect(args).toContain('/VERYSILENT')
    expect(args).toContain('/NORESTART')
    expect(args).toContain('/DSHA11YUPDATE=4242')
    expect(args).toContain(`/DIR=${dirname('C:/Apps/DSH A11y/DSH A11y.exe')}`)
    expect(args).not.toContain('/S')
    expect(args).not.toContain('--force-run')
  })
})
