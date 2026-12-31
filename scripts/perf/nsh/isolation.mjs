import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, realpathSync, rmSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadavg, homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { setTimeout as wait } from 'node:timers/promises'
import { reservePort } from '../cdp.mjs'
import { createServer } from 'node:http'
import { ready, serverEnvironment } from './server.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
export const repo = resolve(here, '../../..')
const quote = JSON.stringify

export function capacity() {
  const disk = Number(execFileSync('/bin/df', ['-g', '/tmp'], { encoding: 'utf8' }).trim().split('\n').at(-1).split(/\s+/)[3])
  const load = loadavg()[0]
  const free = Number(execFileSync('/usr/bin/memory_pressure', ['-Q'], { encoding: 'utf8' }).match(/(\d+)%/)?.[1])
  const swap = Number(execFileSync('/usr/sbin/sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8' }).match(/used =\s*([\d.]+)M/)?.[1])
  if (process.platform !== 'darwin' || !(disk > 40) || !(load < 8) || !(free >= 35) || !Number.isFinite(swap)) throw new Error('capacity')
  return { disk, load, free, swap }
}

export function packageWindow(root) {
  const bundle = join(root, 'Bench.app')
  const template = realpathSync(join(repo, 'packages/electron/node_modules/electron/dist/Electron.app'))
  execFileSync('/bin/cp', ['-cR', template, bundle])
  const resources = join(bundle, 'Contents/Resources')
  rmSync(join(resources, 'default_app.asar'))
  const app = join(resources, 'app')
  mkdirSync(app)
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'nsh-bench', version: '1.0.0', main: 'window.cjs' }))
  copyFileSync(join(here, 'window.cjs'), join(app, 'window.cjs'))
  copyFileSync(join(here, 'requests.cjs'), join(app, 'requests.cjs'))
  const preload = readFileSync(join(repo, 'packages/electron/preload.cjs'), 'utf8')
  const token = "readArgValue('--openchamber-client-token')"
  if (!preload.includes(token)) throw new Error('preload')
  writeFileSync(join(app, 'preload.cjs'), preload.replace(token, "ipcRenderer.sendSync('openchamber:read-runtime-config').clientToken"))
  const binary = join(bundle, 'Contents/MacOS/Bench')
  execFileSync('/bin/mv', [join(bundle, 'Contents/MacOS/Electron'), binary])
  execFileSync('/usr/bin/plutil', ['-replace', 'CFBundleExecutable', '-string', 'Bench', join(bundle, 'Contents/Info.plist')])
  return binary
}

export async function verifyIsolation(root) {
  const allowed = createServer((_req, res) => res.end('fixture'))
  const forbidden = createServer((_req, res) => res.end('forbidden'))
  let probe
  try {
    for (const server of [allowed, forbidden]) {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
    }
    const port = await reservePort()
    const script = `process.once('message',async ({id,params})=>{
      const http=require('node:http')
      const {once}=require('node:events')
      const read=port=>fetch('http://127.0.0.1:'+port,{signal:AbortSignal.timeout(2000)}).then(r=>r.text()).catch(()=>null)
      const listener=http.createServer()
      listener.listen(params.port,'127.0.0.1')
      await once(listener,'listening')
      const ok=await read(params.allowed)==='fixture' && await read(params.forbidden)===null
      process.send({id,result:ok},()=>process.exit(0))
    })`
    probe = launch(root, realpathSync(process.execPath), ['-e', script], { HOME: root, TMPDIR: root }, allowed.address().port, port)
    const ok = await probe.call('verify', { allowed: allowed.address().port, forbidden: forbidden.address().port, port }, 5000)
    if (!ok) throw new Error('isolation')
  } finally {
    await probe?.close()
    for (const server of [allowed, forbidden]) {
      server.close()
      server.closeAllConnections()
    }
  }
}

export function policy(root, executable, remote, local, blood) {
  const app = resolve(executable, '../../..')
  const helper = local ? `(literal ${quote(executable)})` : `(subpath ${quote(app)})`
  return `(version 1)
    (allow default)
    (deny network* (with no-log))
    (allow network-outbound (remote ip "localhost:${remote}"))
    ${local ? `(allow network-bind network-inbound (local ip "localhost:${local}"))` : ''}
    (deny file-write* (require-not (subpath ${quote(blood?.profile ?? root)})) (with no-log))
    (allow file-write* (literal "/dev/null") (literal "/dev/urandom"))
    (deny file-read* (subpath ${quote(homedir())}) (with no-log))
    (allow file-read-metadata (literal ${quote(homedir())}) (literal ${quote(resolve(repo, '..'))}))
    (allow file-read* (subpath ${quote(root)}) (subpath ${quote(blood?.base ?? repo)}) (literal ${quote(executable)}))
    (deny process-exec (with no-log))
    (allow process-exec ${helper})`
}

function launch(root, executable, args, env, remote, local) {
  const child = spawn('/usr/bin/sandbox-exec', ['-p', policy(root, executable, remote, local), executable, ...args], {
    cwd: root, env, stdio: ['ignore', 'ignore', 'pipe', local ? 'ipc' : 'pipe'], detached: true,
  })
  const pending = new Map()
  child.stderr.on('data', chunk => {
    const fatal = chunk.toString().match(/(?:FATAL|ERROR):[\w/.-]+:\d+|exit_code=[-\d]+|[Ss]andbox[\w -]{0,60}|[Oo]peration not permitted/g)
    if (fatal) console.error(fatal.slice(0, 3))
    const codes = chunk.toString().match(/\b(?:ERR_[A-Z_]+|EACCES|EPERM|ENOENT|SIG[A-Z]+|[A-Za-z]+Error)\b/g)
    if (codes) console.error([...new Set(codes)])
  })
  let serial = 0
  const ended = once(child, 'exit').catch(() => [])
  const pipe = child.stdio[3]
  const receive = ({ id, result, error, line, errno }) => {
    if (error) console.error({ line, errno })
    const task = pending.get(id)
    if (task) error ? task.reject(new Error('child')) : task.resolve(result)
  }
  if (local) child.on('message', receive)
  else {
    pipe.on('error', () => {})
    createInterface({ input: pipe }).on('error', () => {}).on('line', line => receive(JSON.parse(line)))
  }
  void ended.then(([code, signal]) => {
    if (pending.size) console.error({ code, signal })
    for (const job of pending.values()) job.reject(new Error('exit'))
  })
  return {
    pid: child.pid,
    async call(method, params = {}, timeout = 30000) {
      if (local ? !child.connected : !pipe.writable) throw new Error('closed')
      const id = ++serial
      let timer
      try {
        return await new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject })
          timer = setTimeout(() => reject(new Error('timeout')), timeout)
          const sent = error => { if (error) reject(error) }
          if (local) child.send({ id, method, params }, sent)
          else pipe.write(`${JSON.stringify({ id, method, params })}\n`, sent)
        })
      } finally {
        clearTimeout(timer)
        pending.delete(id)
      }
    },
    async close() {
      if (!child.pid) return
      if (child.exitCode === null && !child.signalCode) {
        if (child.connected) child.disconnect()
        else pipe?.end()
        await Promise.race([ended, wait(1500, undefined, { ref: false })])
      }
      try { process.kill(-child.pid, 'SIGKILL') } catch (error) { if (error.code !== 'ESRCH') throw error }
      await ended
    },
  }
}

export async function desktop({ root, profile, directory, blood, executable, stream, storage, machines, dist, stage, owned }) {
  const port = await reservePort()
  const home = join(root, 'home')
  const env = {
    HOME: home, TMPDIR: root, USERPROFILE: home, PATH: '/usr/bin:/bin', SHELL: '/usr/bin/false',
    LANG: 'en_US.UTF-8', XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local/share'),
    XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local/state'),
    OPENCHAMBER_DATA_DIR: profile, OPENCHAMBER_RUNTIME: 'desktop',
    OPENCHAMBER_DESKTOP_USER_DATA_DIR: join(root, 'userData'),
  }
  mkdirSync(env.OPENCHAMBER_DESKTOP_USER_DATA_DIR, { recursive: true })
  const settings = JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8'))
  if (!Array.isArray(settings.projects)) throw new Error('settings')
  stage('server')
  const local = serverEnvironment({ root, profile, directory, dist, stream, version: blood.version })
  const rules = policy(root, blood.executable, local.OPENCHAMBER_LOCAL_OPENCODE_PORT, port, { base: blood.base, profile })
  const server = spawn('/usr/bin/sandbox-exec', ['-p', rules, blood.executable, '--port', String(port)], {
    cwd: root, env: { ...env, ...local }, stdio: ['ignore', 'ignore', 'pipe'], detached: true,
  })
  const ended = once(server, 'exit').catch(() => [])
  owned.push({ async close() {
    if (!server.pid || server.exitCode !== null || server.signalCode) return
    server.kill('SIGTERM')
    await Promise.race([ended, wait(5000, undefined, { ref: false })])
    if (server.exitCode === null && !server.signalCode) server.kill('SIGKILL')
    await ended
  } })
  await ready(server, port)
  const token = local.OPENCHAMBER_LOCAL_TOKEN
  stage('window')
  // Seatbelt cannot be initialized twice. Helpers inherit the enclosing
  // sandbox-exec profile, including its port, write and exec restrictions.
  const window = launch(root, executable, ['--no-sandbox', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--no-first-run', `--user-data-dir=${env.OPENCHAMBER_DESKTOP_USER_DATA_DIR}`], env, port)
  owned.push(window)
  const info = await window.call('boot', { port, token, storage, machines, dist, bounds: settings.desktopWindowState })
  if (!info.packaged || !info.renderer) throw new Error('window')
  return { call: window.call, info, pids: { server: server.pid, main: window.pid, renderer: info.renderer } }
}
