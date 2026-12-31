import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test'
import type { UpdateInfo } from '@/lib/desktop'

let restartAttempts = 0
let restartOutcome: 'pending' | 'reject' | 'success' = 'pending'
let desktopCheckResult: UpdateInfo | null = null
let desktopCheckError: Error | null = null
let downloadHandler: () => Promise<boolean> = async () => true
let idleQueueResult: 'waiting' | 'unavailable' | 'failure' = 'waiting'
let runtime: 'desktop' | 'web' = 'desktop'
const defaultServerAnswer = () => Response.json({ available: false, nextSuggestedCheckInSec: 3600 })
let serverAnswer: () => Response | Promise<Response> = defaultServerAnswer

mock.module('@/lib/runtime-fetch', () => ({
  runtimeFetch: async () => serverAnswer(),
}))

const desktop = await import('@/lib/desktop')
// restartToApplyUpdate is the seam for the real quitAndInstall() flow; Squirrel
// accepts one install per app session, so the store must not invoke it twice.
mock.module('@/lib/desktop', () => ({
  ...desktop,
  isVSCodeRuntime: () => false,
  isWebRuntime: () => runtime === 'web',
  isElectronShell: () => runtime === 'desktop',
  isDesktopLocalOriginActive: () => true,
  hasDesktopInvoke: () => true,
  invokeDesktop: async (command: string) => {
    if (command !== 'desktop_queue_idle_update') return null
    if (idleQueueResult === 'failure') throw new Error('The command is disabled and cannot be executed')
    if (idleQueueResult === 'unavailable') return null
    return { phase: 'waiting', reason: null, remainingMs: 0, version: '2.0.0', channel: 'stable' }
  },
  checkForDesktopUpdates: () => desktopCheckError ? Promise.reject(desktopCheckError) : Promise.resolve(desktopCheckResult),
  downloadDesktopUpdate: () => downloadHandler(),
  restartToApplyUpdate: () => {
    restartAttempts += 1
    if (restartOutcome === 'pending') {
      return new Promise<boolean>(() => {})
    }
    if (restartOutcome === 'reject') {
      return Promise.reject(new Error('The command is disabled and cannot be executed'))
    }
    return Promise.resolve(true)
  },
}))

const { checkConnectedServerForUpdates, parseUpdateCheckResponse, useUpdateStore } = await import('./useUpdateStore')
const { getUpdateCheckErrorMessage } = await import('@/lib/updateCheckError')
const { formatMessage, useI18nStore } = await import('@/lib/i18n/store')

const updaterDisabledError = () => formatMessage(useI18nStore.getState().dictionary, 'updateDialog.error.updaterDisabled')

describe('useUpdateStore restartToUpdate', () => {
  beforeEach(() => {
    restartAttempts = 0
    restartOutcome = 'pending'
    useUpdateStore.setState({
      checking: false,
      available: true,
      downloading: false,
      downloaded: true,
      installing: false,
      idlePhase: 'idle',
      idleReason: null,
      idleRemainingMs: 0,
      info: null,
      progress: null,
      error: null,
      runtimeType: 'desktop',
      lastChecked: null,
      nextCheckInSec: null,
    })
  })

  test('a second click while the restart is in flight does not touch the updater again', async () => {
    void useUpdateStore.getState().restartToUpdate()
    await useUpdateStore.getState().restartToUpdate()

    expect(restartAttempts).toBe(1)
    expect(useUpdateStore.getState().installing).toBe(true)
    expect(useUpdateStore.getState().error).toBeNull()
  })

  test('a failed install re-enables the restart button and surfaces the installer error', async () => {
    restartOutcome = 'reject'

    await useUpdateStore.getState().restartToUpdate()

    expect(useUpdateStore.getState().installing).toBe(false)
    expect(useUpdateStore.getState().error).toBe(updaterDisabledError())

    // The retry path from #3204 stays intact: after the failure the button is
    // clickable and invoking it again reaches the updater once more.
    restartOutcome = 'success'
    await useUpdateStore.getState().restartToUpdate()

    expect(restartAttempts).toBe(2)
    expect(useUpdateStore.getState().error).toBeNull()
  })

  test('a successful restart keeps the restarting state until the app quits', async () => {
    restartOutcome = 'success'

    await useUpdateStore.getState().restartToUpdate()

    expect(useUpdateStore.getState().installing).toBe(true)
    expect(useUpdateStore.getState().error).toBeNull()
  })

  test('dismiss clears the restarting state', async () => {
    restartOutcome = 'success'
    await useUpdateStore.getState().restartToUpdate()
    useUpdateStore.getState().dismiss()

    expect(useUpdateStore.getState().installing).toBe(false)
    expect(useUpdateStore.getState().downloaded).toBe(false)
  })
})

describe('useUpdateStore idle install', () => {
  test('queues in the background only after a successful desktop response', async () => {
    useUpdateStore.setState({ downloaded: true, installing: false, runtimeType: 'desktop', idlePhase: 'idle', error: null })
    idleQueueResult = 'waiting'
    expect(await useUpdateStore.getState().queueIdleInstall()).toBe(true)
    expect(useUpdateStore.getState().idlePhase).toBe('waiting')

    useUpdateStore.setState({ idlePhase: 'idle' })
    idleQueueResult = 'failure'
    expect(await useUpdateStore.getState().queueIdleInstall()).toBe(false)
    expect(useUpdateStore.getState().error).toBe(updaterDisabledError())

    idleQueueResult = 'unavailable'
    expect(await useUpdateStore.getState().queueIdleInstall()).toBe(false)
    expect(useUpdateStore.getState().idlePhase).toBe('idle')
    idleQueueResult = 'waiting'
  })

  test('native waiting state remains cancellable after renderer reload and a failed feed check', async () => {
    useUpdateStore.setState({
      runtimeType: null,
      available: false,
      downloaded: false,
      info: null,
      idlePhase: 'idle',
      idleReason: null,
    })
    useUpdateStore.getState().applyIdleUpdate({
      phase: 'waiting',
      reason: 'session',
      remainingMs: 0,
      version: '2.0.0',
      channel: 'stable',
    })
    expect(useUpdateStore.getState()).toMatchObject({ runtimeType: 'desktop', idlePhase: 'waiting', downloaded: false })

    desktopCheckError = new Error('Update feed unavailable')
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState()).toMatchObject({ runtimeType: 'desktop', idlePhase: 'waiting', available: false })
    desktopCheckError = null
  })

  test('a failed install leaves the download available', () => {
    useUpdateStore.setState({ downloaded: true, installing: true, runtimeType: 'desktop' })
    useUpdateStore.getState().applyIdleUpdate({
      phase: 'idle',
      reason: 'install-failed',
      remainingMs: 0,
      version: null,
      channel: null,
    })

    expect(useUpdateStore.getState().installing).toBe(false)
    expect(useUpdateStore.getState().idlePhase).toBe('idle')
    expect(useUpdateStore.getState().idleReason).toBe('install-failed')
    expect(useUpdateStore.getState().downloaded).toBe(true)
  })

  test('an idle install drops the reason of the attempt before it, also for a window that only saw it fail', () => {
    const recorded = {
      installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-a', installFailureVersion: '2.0.0',
    }
    useUpdateStore.setState({
      downloaded: true, installing: false, runtimeType: 'desktop', idlePhase: 'counting', ...recorded,
    })
    useUpdateStore.getState().applyIdleUpdate({
      phase: 'installing',
      reason: null,
      remainingMs: 0,
      version: '2.0.0',
      channel: 'stable',
    })
    expect(useUpdateStore.getState()).toMatchObject({
      installing: true, installFailure: null, installFailureId: null, installFailureVersion: null,
    })

    useUpdateStore.setState({ ...recorded })
    useUpdateStore.getState().applyIdleUpdate({
      phase: 'idle',
      reason: 'install-failed',
      remainingMs: 0,
      version: null,
      channel: null,
    })
    expect(useUpdateStore.getState()).toMatchObject({ installing: false, idleReason: 'install-failed', installFailure: null })
  })
})

describe('parseUpdateCheckResponse', () => {
  test('keeps the reasons the server cannot install an update and drops unknown ones', () => {
    expect(parseUpdateCheckResponse({ available: true, installBlocked: 'manual-install' }).installBlocked).toBe('manual-install')
    expect(parseUpdateCheckResponse({ available: true, installBlocked: 'container' }).installBlocked).toBe('container')
    expect(parseUpdateCheckResponse({ available: true, installBlocked: 'service-manager' }).installBlocked).toBe('service-manager')
    expect(parseUpdateCheckResponse({ available: true, installBlocked: 'desktop-host' }).installBlocked).toBe('desktop-host')
    expect(parseUpdateCheckResponse({ available: true, installBlocked: 'something-else' }).installBlocked).toBeUndefined()
  })

  test('keeps an OpenCode block only with both versions it names', () => {
    expect(parseUpdateCheckResponse({
      available: true,
      installBlocked: 'opencode-version',
      requiredOpenCodeVersion: '2.3.0',
      openCodeVersion: '2.2.6',
    })).toMatchObject({ installBlocked: 'opencode-version', requiredOpenCodeVersion: '2.3.0', openCodeVersion: '2.2.6' })
    expect(parseUpdateCheckResponse({ available: true, installBlocked: 'container', requiredOpenCodeVersion: '2.3.0', openCodeVersion: '2.2.6' }))
      .toMatchObject({ installBlocked: 'container', requiredOpenCodeVersion: '2.3.0', openCodeVersion: '2.2.6' })
    expect(parseUpdateCheckResponse({ available: true, installBlocked: 'opencode-version', openCodeVersion: '2.2.6' }))
      .toMatchObject({ installBlocked: undefined, requiredOpenCodeVersion: undefined, openCodeVersion: undefined })
  })
})

describe('useUpdateStore checkForUpdates', () => {
  const downloadedState = {
    checking: false,
    available: true,
    downloading: false,
    downloaded: true,
    installing: false,
    info: { available: true, currentVersion: '1.0.0', version: '2.0.0' },
    progress: { downloaded: 10, total: 20 },
    error: null,
    runtimeType: 'desktop' as const,
    lastChecked: null,
    nextCheckInSec: null,
  }

  beforeEach(() => {
    desktopCheckError = null
    downloadHandler = async () => true
    desktopCheckResult = { available: true, currentVersion: '1.0.0', version: '2.0.0' }
    useUpdateStore.setState({ ...downloadedState })
  })

  test('a different offered version drops the downloaded payload', async () => {
    desktopCheckResult = { available: true, currentVersion: '1.0.0', version: '2.1.0' }

    await useUpdateStore.getState().checkForUpdates()

    expect(useUpdateStore.getState().downloaded).toBe(false)
    expect(useUpdateStore.getState().downloading).toBe(false)
    expect(useUpdateStore.getState().progress).toBeNull()
  })

  test('a recorded install failure of the offered release is reported with its translated reason', async () => {
    desktopCheckResult = {
      available: true,
      currentVersion: '1.0.0',
      version: '2.0.0',
      installFailure: 'Code signature at URL file:///staging/OpenChamber.app/ did not pass validation',
      installFailureId: 'failure-a',
      installFailureVersion: '2.0.0',
    }

    await useUpdateStore.getState().checkForUpdates()

    expect(useUpdateStore.getState().installFailure).toBe(
      formatMessage(useI18nStore.getState().dictionary, 'updateDialog.error.signatureRejected'),
    )
    expect(useUpdateStore.getState().installFailureId).toBe('failure-a')
    expect(useUpdateStore.getState().installFailureVersion).toBe('2.0.0')
    expect(useUpdateStore.getState().downloaded).toBe(true)
  })

  test('a release without a recorded failure clears the earlier one, and a new restart attempt clears it too', async () => {
    useUpdateStore.setState({ installFailure: 'stale reason', installFailureId: 'failure-old' })
    desktopCheckResult = { available: true, currentVersion: '1.0.0', version: '2.0.0', installFailure: null }

    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState().installFailure).toBeNull()
    expect(useUpdateStore.getState().installFailureId).toBeNull()

    desktopCheckResult = {
      available: true,
      currentVersion: '1.0.0',
      version: '2.0.0',
      installFailure: 'The command is disabled and cannot be executed',
      installFailureId: 'failure-b',
    }
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState().installFailure).toBe(updaterDisabledError())
    expect(useUpdateStore.getState().installFailureId).toBe('failure-b')

    restartOutcome = 'pending'
    void useUpdateStore.getState().restartToUpdate()
    expect(useUpdateStore.getState().installFailure).toBeNull()
    expect(useUpdateStore.getState().installFailureId).toBeNull()
    expect(useUpdateStore.getState().installFailureVersion).toBeNull()
  })

  test('a download follows the failure of the release it checks, not the one it left', async () => {
    useUpdateStore.setState({ installFailure: 'stale reason', installFailureId: 'failure-old' })
    desktopCheckResult = { available: true, currentVersion: '1.0.0', version: '2.1.0', installFailure: null }

    await useUpdateStore.getState().downloadUpdate()

    expect(useUpdateStore.getState().info?.version).toBe('2.1.0')
    expect(useUpdateStore.getState().installFailure).toBeNull()
    expect(useUpdateStore.getState().installFailureId).toBeNull()
  })

  test('a reason recorded for another release is kept for the notice and names its release', async () => {
    desktopCheckResult = {
      available: true,
      currentVersion: '1.0.0',
      version: '2.1.0',
      installFailure: 'The downloaded AppImage is damaged.',
      installFailureId: 'failure-c',
      installFailureVersion: '2.0.0',
    }

    await useUpdateStore.getState().checkForUpdates()

    expect(useUpdateStore.getState()).toMatchObject({
      installFailure: 'The downloaded AppImage is damaged.',
      installFailureId: 'failure-c',
      installFailureVersion: '2.0.0',
    })
  })

  test('background progress follows the offered version and stops on failure or verified completion', () => {
    useUpdateStore.setState({ downloaded: false, transfer: null })
    const { applyTransfer } = useUpdateStore.getState()
    const version = '2.0.0'
    applyTransfer({ version: 'unrelated', status: 'downloading' })
    expect(useUpdateStore.getState().transfer).toBeNull()
    applyTransfer({ version, status: 'downloading', progress: { downloaded: 64, total: 100 } })
    expect(useUpdateStore.getState().transfer?.progress?.downloaded).toBe(64)
    applyTransfer({ version, status: 'failed' })
    expect(useUpdateStore.getState().transfer?.status).toBe('failed')
    applyTransfer({ version, status: 'ready' })
    applyTransfer({ version, status: 'downloading' })
    expect(useUpdateStore.getState()).toMatchObject({ downloaded: true, transfer: null })
  })

  test('the same offered version keeps the downloaded payload', async () => {
    await useUpdateStore.getState().checkForUpdates()

    expect(useUpdateStore.getState().downloaded).toBe(true)
  })

  test('a fresh renderer picks up an already downloaded update', async () => {
    useUpdateStore.setState({ downloaded: false, info: null })
    desktopCheckResult = { available: true, downloaded: true, currentVersion: '1.0.0', version: '2.0.0' }
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState().downloaded).toBe(true)
  })

  test('an authoritative no-update clears payload state', async () => {
    desktopCheckResult = { available: false, currentVersion: '1.0.0' }
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState().downloaded).toBe(false)
    expect(useUpdateStore.getState().downloading).toBe(false)
    expect(useUpdateStore.getState().progress).toBeNull()
  })

  test('a failed feed check preserves the ready payload and reports the error', async () => {
    desktopCheckError = new Error('Unable to check for updates (ENOTFOUND)')
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState().downloaded).toBe(true)
    expect(useUpdateStore.getState().info?.version).toBe('2.0.0')
    expect(useUpdateStore.getState().error).toBe(getUpdateCheckErrorMessage(desktopCheckError))
    expect(useUpdateStore.getState().error).not.toContain('ENOTFOUND')
  })

  test('a missing bridge result preserves the ready payload', async () => {
    desktopCheckResult = null
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState().downloaded).toBe(true)
    expect(useUpdateStore.getState().info?.version).toBe('2.0.0')
    expect(useUpdateStore.getState().error).not.toBeNull()
  })

  test('a no-update check keeps an active download locked until it finishes', async () => {
    let finish!: (value: boolean) => void
    let started!: () => void
    const downloading = new Promise<void>((resolve) => { started = resolve })
    downloadHandler = () => {
      started()
      return new Promise<boolean>((resolve) => { finish = resolve })
    }
    useUpdateStore.setState({ downloaded: false })
    const download = useUpdateStore.getState().downloadUpdate()
    await downloading
    desktopCheckResult = { available: false, currentVersion: '1.0.0' }
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState().downloading).toBe(true)
    expect(useUpdateStore.getState().downloaded).toBe(false)
    finish(true)
    await download
    expect(useUpdateStore.getState().downloading).toBe(false)
    expect(useUpdateStore.getState().downloaded).toBe(false)
  })

  test('download A, check B, finish A keeps B unready and blocks duplicate downloads', async () => {
    let finish!: (value: boolean) => void
    let started!: () => void
    const downloading = new Promise<void>((resolve) => { started = resolve })
    let calls = 0
    downloadHandler = () => {
      calls += 1
      started()
      return new Promise<boolean>((resolve) => { finish = resolve })
    }
    useUpdateStore.setState({ downloaded: false })
    const download = useUpdateStore.getState().downloadUpdate()
    await downloading
    desktopCheckResult = { available: true, currentVersion: '1.0.0', version: '2.1.0' }
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState().downloading).toBe(true)
    await useUpdateStore.getState().downloadUpdate()
    expect(calls).toBe(1)
    finish(true)
    await download
    expect(useUpdateStore.getState().info?.version).toBe('2.1.0')
    expect(useUpdateStore.getState().downloaded).toBe(false)
    expect(useUpdateStore.getState().downloading).toBe(false)
    expect(useUpdateStore.getState().progress).toBeNull()
  })

  test('finishing A in one renderer cannot enable restart for B in another renderer', async () => {
    restartAttempts = 0
    const secondRendererModule = './useUpdateStore.ts?second-renderer'
    const { useUpdateStore: secondRenderer }: typeof import('./useUpdateStore') = await import(secondRendererModule)
    expect(secondRenderer).not.toBe(useUpdateStore)
    const updaterModule = '../../../electron/updater-check.mjs'
    const { downloadPendingDesktopUpdate } = await import(updaterModule)
    const state = { pendingUpdate: { version: '2.0.0', electronUpdate: {} }, updateDownloadPromise: null }
    let finish!: (files: string[]) => void
    let started!: () => void
    const downloading = new Promise<void>((resolve) => { started = resolve })
    let secondStarted!: () => void
    const secondDownloading = new Promise<void>((resolve) => { secondStarted = resolve })
    let downloadCalls = 0
    const autoUpdater = {
      downloadUpdate: () => {
        started()
        return new Promise<string[]>((resolve) => { finish = resolve })
      },
    }
    downloadHandler = async () => {
      const download = downloadPendingDesktopUpdate({ autoUpdater, state })
      if (++downloadCalls === 2) secondStarted()
      await download
      return true
    }
    useUpdateStore.setState({ downloaded: false })
    const firstDownload = useUpdateStore.getState().downloadUpdate()
    await downloading
    state.pendingUpdate = { version: '2.1.0', electronUpdate: {} }
    desktopCheckResult = { available: true, currentVersion: '1.0.0', version: '2.1.0' }
    secondRenderer.setState({ ...downloadedState, downloaded: false, info: desktopCheckResult })
    const secondDownload = secondRenderer.getState().downloadUpdate()
    await secondDownloading
    finish(['/cache/A'])
    await Promise.all([firstDownload, secondDownload])
    expect(useUpdateStore.getState().downloaded).toBe(true)
    expect(secondRenderer.getState().info?.version).toBe('2.1.0')
    expect(secondRenderer.getState().downloaded).toBe(false)
    expect(secondRenderer.getState().error).toContain('already in progress')
    await secondRenderer.getState().restartToUpdate()
    expect(restartAttempts).toBe(0)
  })
})

describe('web update check', () => {
  const registryFailure = 'Unable to read the latest version from the npm registry (ENOTFOUND)'
  const failedCheck = () => Response.json({ available: false, currentVersion: '2.11.1', error: registryFailure })

  beforeEach(() => {
    runtime = 'web'
    useUpdateStore.setState({
      available: true,
      info: { available: true, currentVersion: '2.11.1', version: '2.11.2' },
      error: null,
      runtimeType: 'web',
    })
  })

  afterEach(() => {
    runtime = 'desktop'
    serverAnswer = defaultServerAnswer
  })

  const invalidAnswer = formatMessage(useI18nStore.getState().dictionary, 'updateDialog.error.checkInvalidAnswer')
  const failures = [
    ['the error the server reports', failedCheck, getUpdateCheckErrorMessage(new Error(registryFailure))],
    ['a failed request', () => new Response('<html>Bad gateway</html>', { status: 502 }), 'Server responded with 502'],
    ['malformed JSON', () => new Response('<html>Sign in</html>'), invalidAnswer],
    ['an answer without a result', () => Response.json({}), invalidAnswer],
  ] as const
  for (const [name, answer, error] of failures) {
    test(`a failed check drops the last offer and shows ${name} instead of up to date`, async () => {
      serverAnswer = answer
      await useUpdateStore.getState().checkForUpdates()
      expect(useUpdateStore.getState()).toMatchObject({ available: false, info: null, error })
    })
  }

  test('a successful check offers the release', async () => {
    serverAnswer = () => Response.json({ available: true, version: '2.12.0', currentVersion: '2.11.1' })
    await useUpdateStore.getState().checkForUpdates()
    expect(useUpdateStore.getState()).toMatchObject({ available: true, error: null, info: { version: '2.12.0' } })
  })

  test('an older Stable answer cannot restore its offer after the newer Canary check failed', async () => {
    let releaseStable!: (response: Response) => void
    serverAnswer = () => new Promise<Response>((resolve) => { releaseStable = resolve })
    const stable = useUpdateStore.getState().checkForUpdates()
    serverAnswer = failedCheck
    await useUpdateStore.getState().checkForUpdates()
    const failed = { checking: false, available: false, info: null, error: getUpdateCheckErrorMessage(new Error(registryFailure)) }
    expect(useUpdateStore.getState()).toMatchObject(failed)

    releaseStable(Response.json({ available: true, version: '2.11.2', currentVersion: '2.11.1' }))
    await stable
    expect(useUpdateStore.getState()).toMatchObject(failed)
  })

  test('an older answer leaves the newer check running and its caller waits for that result', async () => {
    const release: Array<(response: Response) => void> = []
    serverAnswer = () => new Promise<Response>((resolve) => { release.push(resolve) })
    const older = useUpdateStore.getState().checkForUpdates().then(() => useUpdateStore.getState())
    const newer = useUpdateStore.getState().checkForUpdates()
    const settledVersions: Array<string | undefined> = []
    const unsubscribe = useUpdateStore.subscribe((state) => { if (!state.checking) settledVersions.push(state.info?.version) })
    release[0](Response.json({ available: false, version: '2.11.1', currentVersion: '2.11.1' }))
    release[1](Response.json({ available: true, version: '2.12.0', currentVersion: '2.11.1' }))

    const seenByOlder = await older
    await newer
    unsubscribe()
    expect(settledVersions).toEqual(['2.12.0'])
    expect(seenByOlder).toMatchObject({ checking: false, available: true, info: { version: '2.12.0' } })
  })

  test('a connected server reports the error from its check', async () => {
    serverAnswer = failedCheck
    await expect(checkConnectedServerForUpdates()).rejects.toThrow(registryFailure)
  })
})
