import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CdpClient, findPageTarget, launchChrome, resolveChrome, wait } from '../../scripts/perf/cdp.mjs'
import { serve } from './site.mjs'
import { pageDriver } from './page.mjs'

async function attach(profile, browser) {
  const file = join(profile, 'DevToolsActivePort')
  const deadline = Date.now() + 10_000
  while (!existsSync(file)) {
    if (browser.exitCode !== null || browser.signalCode || Date.now() >= deadline) throw Error('Chrome did not start')
    await wait(20)
  }
  const port = Number(readFileSync(file, 'utf8').split('\n')[0])
  if (!Number.isInteger(port) || port < 1) throw Error('Missing Chrome debugging port')
  const target = await findPageTarget(port)
  const client = new CdpClient(target.webSocketDebuggerUrl)
  await client.connect()
  return client
}

function recorder(page, output, phases) {
  let baseline
  let previous
  let sequence = 0
  return async command => {
    const start = performance.now()
    const name = sequence === 0 ? 'before' : `after-${sequence}`
    sequence++
    const save = (suffix, data, encoding) => writeFileSync(join(output, name + suffix), data, { flag: 'wx', encoding })
    const result = { name, command }
    try {
      if (!previous || command === 'replay') await page.navigate()
      const state = await page.prepare(command, previous)
      // Even a rejected frame consumed its update. Wait for a new revision
      // when the agent saves the correction and immediately asks for `after`.
      previous = state
      result.readyMs = Math.round(performance.now() - start)
      const png = await page.screenshot()
      save('.png', png, 'base64')
      result.frameMs = Math.round(performance.now() - start)
      if (!baseline) result.phases = { ...phases, beforeMs: Math.round(performance.now()) }
      result.state = state
      await page.verifyFrame(command, state)
      if (baseline) {
        const { png: diff, pixels, total } = await page.diff(baseline, png)
        save('.diff.png', diff, 'base64')
        Object.assign(result, { pixels, total })
      }
      if (page.errors.length) throw Error(page.errors[0])
      baseline ??= png
    } catch (error) {
      result.error = error.message
      if (!result.state) {
        const screenshot = await page.screenshot().catch(() => null)
        if (screenshot) save('.error.png', screenshot, 'base64')
      }
    }
    result.elapsedMs = Math.round(performance.now() - start)
    result.errors = page.errors.splice(0)
    save('.json', JSON.stringify(result, null, 2))
    const { state, ...summary } = result
    return { ...summary, mode: state?.mode, revision: state?.revision }
  }
}

export async function start(scene, output, headed) {
  process.umask(0o077)
  const scratch = mkdtempSync(join(tmpdir(), 'react-lab-'))
  const profile = join(scratch, 'profile')
  const phases = {}
  let client, browser, site, busy = false
  const control = createServer()
  const stopped = Promise.withResolvers()
  const stop = () => stopped.resolve()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    for (const name of Object.keys(process.env)) {
      if (!['PATH', 'TMPDIR', 'LANG', 'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XAUTHORITY'].includes(name)) delete process.env[name]
    }
    process.env.HOME = scratch
    browser = launchChrome({
      chrome: resolveChrome(), profileDir: profile, port: 0, headless: !headed,
      extraArgs: [
        '--disable-sync', '--disable-component-update', '--disable-extensions', '--disable-default-apps',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=127.0.0.1',
      ],
    })
    browser.once('exit', stop)
    browser.once('error', error => { console.error(error.message); stop() })
    const results = await Promise.allSettled([
      serve(scene, scratch).then(value => { site = value; phases.viteMs = Math.round(performance.now()) }),
      attach(profile, browser).then(value => { client = value; phases.chromeMs = Math.round(performance.now()) }),
    ])
    for (const result of results) if (result.status === 'rejected') throw result.reason
    client.socket.addEventListener('close', stop)
    const page = pageDriver(client, site.url, site.key)
    await page.connect()
    const capture = recorder(page, output, phases)
    const initial = await capture('start')
    if (initial.error) throw Error(`${initial.error} (see ${output}/before.json)`)
    control.on('connection', socket => {
      socket.setTimeout(45_000, () => socket.destroy())
      socket.on('error', () => socket.destroy())
      socket.once('data', async data => {
        const command = data.toString().trim()
        const reply = value => socket.end(JSON.stringify(value))
        if (command === 'close') {
          stopped.resolve(reply)
          return
        }
        if (busy) return reply({ error: 'Capture in progress' })
        busy = true
        try {
          if (command === 'focus') {
            if (!headed) throw Error('Start with --headed for interactive use')
            await client.send('Page.bringToFront')
            reply({ focused: true })
          } else if (['after', 'snap', 'replay'].includes(command)) reply(await capture(command))
          else reply({ error: 'Unknown command' })
        } catch (error) {
          reply({ error: error.message })
        } finally {
          busy = false
        }
      })
    })
    // Relative socket names also fit macOS's path limit in deep worktrees.
    const cwd = process.cwd()
    process.chdir(output)
    try {
      control.listen('./control.sock')
      await once(control, 'listening')
    } finally {
      process.chdir(cwd)
    }
    console.log(JSON.stringify({ ...initial, output, headed }))
    await stopped.promise
  } finally {
    control.close()
    client?.close()
    if (browser?.pid && browser.exitCode === null && !browser.signalCode) {
      const exited = once(browser, 'exit')
      browser.kill('SIGTERM')
      const force = setTimeout(() => browser.kill('SIGKILL'), 3000)
      await exited
      clearTimeout(force)
    }
    await site?.server.close()
    process.chdir(output)
    rmSync('control.sock', { force: true })
    rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    stop()
    const reply = await stopped.promise
    reply?.({ closed: true })
  }
}
