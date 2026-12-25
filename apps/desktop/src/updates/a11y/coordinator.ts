/** User-authorized update and rollback handling for a signed static DSH A11y feed. */
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { DesktopUpdateState } from '../../ipc.ts'
import { DesktopUpdatePreparationError, downloadFailureDetails } from '../../update-error.ts'
import { A11yFeedState, A11yFeedStateError } from './feed-state.ts'
import { downloadA11yUpdate, verifyA11yUpdateFile } from './download.ts'
import { launchA11yInstaller } from './installer.ts'
import {
  A11yUpdateManifestError,
  DSH_A11Y_FEED_MAX_BYTES,
  selectA11yUpdate,
  verifyA11yUpdateFeed,
  type DshA11yUpdateArtifact,
} from './manifest.ts'

/** Runtime dependencies supplied by the Desktop main process. */
export interface A11yUpdateCoordinatorOptions {
  readonly publish: (state: DesktopUpdateState) => DesktopUpdateState
  readonly beforeRestart: () => Promise<boolean>
  readonly feedUrl: string
  readonly publicKey: string
  readonly releaseOrigin: string
  readonly currentVersion: () => string
  readonly platform?: NodeJS.Platform
  readonly architecture?: string
  readonly dataDirectory: string
  readonly executablePath: string
  readonly installerLogPath: string
  readonly enabled: () => boolean
  readonly fetch?: typeof fetch
  readonly launchInstaller?: typeof launchA11yInstaller
  readonly quit: () => void
}

interface OfferedUpdate {
  readonly version: string
  readonly action: 'update' | 'rollback'
  readonly artifact: DshA11yUpdateArtifact
  readonly digest: string
}

interface PreparedUpdate extends OfferedUpdate {
  readonly path: string
}

function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const cause = 'cause' in error ? error.cause : undefined
  if (cause instanceof Error && 'code' in cause && typeof cause.code === 'string') return `${error.message} ${cause.code}`
  return error.message
}

function errorState(error: unknown, failedOperation: 'check' | 'download' | 'install', version?: string): DesktopUpdateState {
  return {
    phase: 'error',
    failedOperation,
    ...(version === undefined ? {} : { version }),
    message: messageOf(error),
    ...(failedOperation === 'download' ? downloadFailureDetails(error) : {}),
    ...(error instanceof DesktopUpdatePreparationError ? {
      preparationFailure: error.kind,
      ...(error.technicalDetails === undefined ? {} : { technicalDetails: error.technicalDetails }),
    } : {}),
  }
}

/**
 * State machine for signed checks, verified downloads, rollback eligibility, and Inno Setup handoff.
 * It never downloads during a check and never launches an installer without a separate install call.
 */
export class A11yUpdateCoordinator {
  private current: DesktopUpdateState = { phase: 'idle' }
  private offered: OfferedUpdate | undefined
  private prepared: PreparedUpdate | undefined
  private generation = 0
  private disposed = false
  private handedOff = false
  private checkOperation: Promise<DesktopUpdateState> | undefined
  private downloadOperation: Promise<DesktopUpdateState> | undefined
  private installOperation: Promise<DesktopUpdateState> | undefined
  private downloadAbort: AbortController | undefined
  private readonly sequence: A11yFeedState
  private readonly fetchImpl: typeof fetch
  private readonly launchInstaller: typeof launchA11yInstaller

  /** @param options - Injected application lifecycle, trust anchor, and private paths. */
  constructor(private readonly options: A11yUpdateCoordinatorOptions) {
    this.sequence = new A11yFeedState(join(options.dataDirectory, 'a11y-update-sequence.json'))
    this.fetchImpl = options.fetch ?? ((...args) => globalThis.fetch(...args))
    this.launchInstaller = options.launchInstaller ?? launchA11yInstaller
  }

  /** Latest observable state. */
  get state(): DesktopUpdateState { return this.current }
  /** Confirmation revision retained for the shared UI flow; this fixed feed has no channel transition. */
  get revision(): number { return this.generation }
  /** Action currently offered; used to select the rollback warning. */
  get action(): 'update' | 'rollback' | undefined { return this.offered?.action }
  /** DSH A11y has one stable feed; retained for the shared Desktop update IPC plumbing. */
  get selectedChannel(): 'stable' { return 'stable' }
  /** A11y has no channel-specific configuration to suspend. */
  get configurationFailure(): undefined { return undefined }

  /**
   * Reject the retired channel controls without altering the single fixed feed.
   * @param channel - Requested legacy channel.
   * @returns Unchanged only when the request names the fixed feed; other values are unavailable.
   */
  switchChannel(channel: 'stable' | 'develop' | 'nightly'): Promise<'applied' | 'unchanged'> {
    if (channel !== 'stable') return Promise.reject(new Error('desktop update: DSH A11y has one fixed feed'))
    return Promise.resolve('unchanged')
  }

  /**
   * Surface an application-level update configuration failure without enabling another feed.
   * @param detail - Safe diagnostic shown in the existing failure presentation.
   */
  suspendConfiguration(detail: string): void {
    this.setState({ phase: 'error', failedOperation: 'configuration', message: detail })
  }

  /**
   * Fetch and authenticate the mutable feed without downloading an installer.
   * @returns Available, idle, or failed check state. Concurrent calls share one operation.
   */
  check(): Promise<DesktopUpdateState> {
    this.assertLive()
    if (this.prepared !== undefined || this.downloadOperation !== undefined
      || this.installOperation !== undefined || this.handedOff) return Promise.resolve(this.current)
    this.checkOperation ??= this.doCheck().finally(() => { this.checkOperation = undefined })
    return this.checkOperation
  }

  /**
   * Download the offer only after the user selected it and confirmed the displayed version and revision.
   * @param version - Exact version shown in the confirmation.
   * @param revision - Revision shown in that confirmation.
   * @returns Downloading, ready, or failed state.
   */
  download(version: string, revision = this.generation): Promise<DesktopUpdateState> {
    this.assertLive()
    if (revision !== this.generation || this.handedOff) return Promise.resolve(this.current)
    if (this.prepared !== undefined && this.prepared.version === version) return Promise.resolve(this.current)
    if (this.downloadOperation !== undefined) return this.downloadOperation
    const offered = this.offered
    if (offered === undefined || offered.version !== version) return Promise.resolve(this.current)
    const operation = this.doDownload(offered).finally(() => { this.downloadOperation = undefined })
    this.downloadOperation = operation
    return operation
  }

  /**
   * Request the existing user confirmation and task drain, then hand off to the verified installer.
   * @param version - Exact version shown in the installation confirmation.
   * @param revision - Revision shown in that confirmation.
   * @returns Installing, ready after cancellation, or failed state.
   */
  install(version: string, revision = this.generation): Promise<DesktopUpdateState> {
    this.assertLive()
    if (revision !== this.generation) return Promise.resolve(this.current)
    if (this.installOperation !== undefined) return this.installOperation
    const prepared = this.prepared
    if (prepared === undefined || prepared.version !== version || this.downloadOperation !== undefined) {
      return Promise.reject(new Error('desktop update: confirmed target is not ready'))
    }
    const operation = this.doInstall(prepared).finally(() => { this.installOperation = undefined })
    this.installOperation = operation
    return operation
  }

  /** Abort in-flight network work and prevent late events from overwriting a closed UI. */
  dispose(): void {
    this.disposed = true
    this.downloadAbort?.abort()
  }

  private assertLive(): void {
    if (this.disposed) throw new Error('desktop update: coordinator is disposed')
  }

  private setState(state: DesktopUpdateState): DesktopUpdateState {
    if (!this.disposed) {
      this.current = state
      this.options.publish(state)
    }
    return state
  }

  private discardPrepared(): void {
    const prepared = this.prepared
    this.prepared = undefined
    if (prepared !== undefined) void rm(prepared.path, { force: true }).catch((error: unknown) => { void error })
  }

  private async fetchFeed(): Promise<Uint8Array> {
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, 30_000)
    try {
      const response = await this.fetchImpl(this.options.feedUrl, {
        redirect: 'error', signal: controller.signal, headers: { accept: 'application/json', 'cache-control': 'no-cache' },
      })
      if (response.status !== 200) throw new A11yUpdateManifestError(`update feed: expected HTTP 200, received ${response.status}`)
      const declared = Number(response.headers.get('content-length'))
      if (Number.isFinite(declared) && declared > DSH_A11Y_FEED_MAX_BYTES) throw new A11yUpdateManifestError('update feed: document is too large')
      if (response.body === null) throw new A11yUpdateManifestError('update feed: response body is missing')
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let total = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > DSH_A11Y_FEED_MAX_BYTES) {
          await reader.cancel()
          throw new A11yUpdateManifestError('update feed: document is too large')
        }
        chunks.push(value)
      }
      const bytes = new Uint8Array(total)
      let offset = 0
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
      return bytes
    } finally {
      clearTimeout(timer)
    }
  }

  private async doCheck(): Promise<DesktopUpdateState> {
    if (!this.options.enabled()) return this.setState({ phase: 'idle' })
    try {
      const accepted = await this.sequence.read()
      const feed = verifyA11yUpdateFeed(await this.fetchFeed(), this.options.publicKey, this.options.releaseOrigin)
      if (!A11yFeedState.accepts(accepted, feed)) throw new A11yFeedStateError('update feed: sequence is older than the last accepted feed')
      await this.sequence.accept(feed)
      const offer = selectA11yUpdate(
        feed.payload,
        this.options.currentVersion(),
        this.options.platform ?? process.platform,
        this.options.architecture ?? process.arch,
      )
      if (offer.kind === 'none') {
        this.discardPrepared()
        this.offered = undefined
        return this.setState({ phase: 'idle' })
      }
      const next: OfferedUpdate = { version: offer.version, action: offer.kind, artifact: offer.artifact, digest: feed.digest }
      if (this.offered?.version !== next.version || this.offered.action !== next.action
        || this.offered.artifact.url !== next.artifact.url || this.offered.artifact.sha256 !== next.artifact.sha256) {
        this.discardPrepared()
        this.offered = next
      }
      return this.setState({ phase: 'available', version: next.version })
    } catch (error) {
      return this.setState(errorState(error, 'check', this.offered?.version))
    }
  }

  private async doDownload(offered: OfferedUpdate): Promise<DesktopUpdateState> {
    const version = offered.version
    this.setState({ phase: 'downloading', version, percent: 0 })
    const controller = new AbortController()
    this.downloadAbort = controller
    try {
      const path = await downloadA11yUpdate({
        artifact: offered.artifact,
        directory: join(this.options.dataDirectory, 'a11y-updates'),
        fetch: this.fetchImpl,
        signal: controller.signal,
        progress: (received, total) => {
          if (this.disposed || this.offered !== offered) return
          const percent = Math.min(100, (received / total) * 100)
          this.setState({ phase: percent >= 100 ? 'verifying' : 'downloading', version, percent })
        },
      })
      if (this.disposed || this.offered !== offered) {
        await rm(path, { force: true })
        return this.current
      }
      this.prepared = { ...offered, path }
      return this.setState({ phase: 'ready', version })
    } catch (error) {
      return this.setState(errorState(error, 'download', version))
    } finally {
      if (this.downloadAbort === controller) this.downloadAbort = undefined
    }
  }

  private async doInstall(prepared: PreparedUpdate): Promise<DesktopUpdateState> {
    const version = prepared.version
    this.setState({ phase: 'installing', version })
    try {
      await verifyA11yUpdateFile(prepared.path, prepared.artifact)
      if (!await this.options.beforeRestart()) return this.setState({ phase: 'ready', version })
      await verifyA11yUpdateFile(prepared.path, prepared.artifact)
      await this.launchInstaller({
        installerPath: prepared.path,
        executablePath: this.options.executablePath,
        waitingPid: process.pid,
        logPath: this.options.installerLogPath,
      })
      this.handedOff = true
      this.options.quit()
      return this.current
    } catch (error) {
      if (error instanceof DesktopUpdatePreparationError) return this.setState(errorState(error, 'install', version))
      return this.setState(errorState(error, 'install', version))
    }
  }
}
