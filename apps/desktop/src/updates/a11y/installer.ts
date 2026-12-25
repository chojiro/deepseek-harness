/** Windows Inno Setup handoff for a verified DSH A11y installer. */
import { spawn } from 'node:child_process'
import { dirname } from 'node:path'

/** Inputs for the fork-owned installer's explicit update mode. */
export interface A11yInstallerInvocation {
  readonly installerPath: string
  readonly executablePath: string
  readonly waitingPid: number
  readonly logPath: string
}

/**
 * Build the Inno Setup arguments used only after the user and task checks have authorized installation.
 * @param invocation - Verified installer, running application, and private log path.
 * @returns Argument vector passed without a shell.
 */
export function a11yInstallerArguments(invocation: A11yInstallerInvocation): string[] {
  return [
    '/VERYSILENT',
    '/SUPPRESSMSGBOXES',
    '/NORESTART',
    '/CLOSEAPPLICATIONS',
    `/DSHA11YUPDATE=${invocation.waitingPid}`,
    `/DIR=${dirname(invocation.executablePath)}`,
    `/LOG=${invocation.logPath}`,
  ]
}

/**
 * Start the installer detached and resolve after the process exists. The installer waits for the old app
 * before changing files, so the caller can request application exit immediately after this promise succeeds.
 * @param invocation - Verified installer and current installation identity.
 * @returns After creating the installer process; later installation failures remain in its log and exit code.
 */
export async function launchA11yInstaller(invocation: A11yInstallerInvocation): Promise<void> {
  const args = a11yInstallerArguments(invocation)
  await new Promise<void>((resolve, reject) => {
    const child = spawn(invocation.installerPath, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    const onError = (error: Error): void => { reject(error) }
    child.once('error', onError)
    child.once('spawn', () => {
      child.off('error', onError)
      child.unref()
      resolve()
    })
  })
}
