import { cpSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { acquireMacHeavyJob } from '../../lib/mac-check-coordination.mjs'
import { build } from './build.mjs'
import { cloneAssets } from './packaged.mjs'
import { lifetime } from './lifetime.mjs'
import { bloodPackage } from './server.mjs'
import { capacity, desktop, packageWindow, verifyIsolation } from './isolation.mjs'
import { scenarios } from './scenarios.mjs'
import { prepareData } from './data.mjs'
import { startStream, getCutoffMs } from './stream.mjs'

let phase = 'arguments'
const stage = name => { phase = name }
let resources, data, guard, cleanupTask, release
const cleanup = () => {
  cleanupTask ??= (async () => {
    clearInterval(guard)
    try { await resources?.finish() } finally {
      if (data) {
        try { console.log(JSON.stringify({ sourceChanged: data.audit().sourceChanged })) }
        finally { data.close() }
      }
    }
  })()
  return cleanupTask
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => {
  void cleanup().finally(() => process.exit(130))
})

async function main() {
  const { values } = parseArgs({ options: {
    modes: { type: 'string', default: 'off,1x,60,120' }, seconds: { type: 'string', default: '12' },
    repeats: { type: 'string', default: '1' }, profile: { type: 'boolean' }, help: { type: 'boolean' },
    seed: { type: 'string', default: '1' }, burst: { type: 'boolean' }, speed: { type: 'string', default: '1' },
    'packaged-ui': { type: 'boolean' },
    'scroll-input': { type: 'string', default: 'gesture' },
    variants: { type: 'string', default: 'closed,opened,nsh,other,nsh-background' },
  } })
  if (values.help) {
    console.log('bun run profile:nsh [--modes off,1x,60,120] [--seconds 12] [--scroll-input gesture|wheel] [--repeats 1] [--profile] [--seed 1] [--burst] [--speed 1] [--packaged-ui]')
    return
  }
  const modes = values.modes.split(',')
  const scrollInput = values['scroll-input']
  if (!['gesture', 'wheel'].includes(scrollInput)) throw new Error('scroll-input')
  const variants = values.variants.split(',')
  if (!variants.every(k => ['closed', 'opened', 'nsh', 'other', 'nsh-background'].includes(k))) throw new Error('variants')
  const seconds = Number(values.seconds), repeats = Number(values.repeats)
  const seed = Number(values.seed), speed = Number(values.speed), burst = !!values.burst
  if (!Number.isSafeInteger(seed) || ![.5, 1, 2, 4].includes(speed)
    || !modes.every(mode => /^(off|0\.5x|1x|2x|4x|1|10|30|60|120|200)$/.test(mode)) || !Number.isInteger(seconds) || seconds < 2 || seconds > 160
    || !Number.isInteger(repeats) || repeats < 1 || repeats > 10) throw new Error('arguments')
  stage('coordination')
  release = await acquireMacHeavyJob('profile')
  stage('capacity')
  const initial = capacity()
  resources = lifetime()
  const { root, profile, owned, shutdown } = resources
  guard = setInterval(() => {
    try {
      if (capacity().swap - initial.swap <= 1024) return
    } catch {}
    console.error(JSON.stringify({ ok: false, phase: 'capacity' }))
    void cleanup().finally(() => process.exit(1))
  }, 15000)
  guard.unref()
  stage('isolation')
  await verifyIsolation(root)
  stage('blood-package')
  const blood = await bloodPackage()
  stage('build')
  const snapshot = values['packaged-ui'] ? cloneAssets(root) : null
  const dist = snapshot?.dist ?? await build(root)
  const executable = packageWindow(root)
  stage('dataset')
  const prepared = await prepareData({ root, profile, cutoffMs: getCutoffMs() })
  data = prepared.dataset
  const { targets, storage, expected } = prepared
  cpSync(profile, join(root, 'seed'), { recursive: true })
  const counts = Object.fromEntries(Object.entries(expected).filter(([, v]) => Number.isFinite(v)))
  const lengths = Object.fromEntries(['nsh', 'other', 'lead'].map(key => [key, targets[key].messages]))
  console.log(JSON.stringify({ expected: counts, lengths, seconds, repeats, seed, speed, burst, ui: snapshot?.info ?? 'source' }))
  for (let pass = 0; pass < repeats; pass++) {
    const pairs = modes.flatMap(mode => variants.map(variant => ({ mode, variant })))
    for (const { mode, variant } of pass % 2 ? pairs.toReversed() : pairs) {
      stage('capacity')
      const host = capacity()
      if (host.swap - initial.swap > 1024) throw new Error('capacity')
      stage('stream')
      const stream = await startStream({ root, data, mode, seed, burst, speed, backgroundOnly: variant === 'nsh-background' && /^\d+$/.test(mode) })
      owned.push(stream)
      try {
        const app = await desktop({ root, profile, directory: targets.lead.directory, blood, executable, stream, storage, machines: data.machines, dist, stage, owned })
        const report = await scenarios({ desktop: app, stream, data, targets, storage, mode, duration: seconds * 1000,
          stage, dist, profile: values.profile, diagnostic: !snapshot, variant, scrollInput })
        console.log(JSON.stringify({ pass, host, ...report }))
      } finally {
        await shutdown()
      }
      rmSync(join(root, 'userData'), { force: true, recursive: true })
      for (const name of readdirSync(profile)) rmSync(join(profile, name), { recursive: true })
      cpSync(join(root, 'seed'), profile, { recursive: true })
    }
  }
}

try { await main() }
catch {
  console.error(JSON.stringify({ ok: false, phase }))
  process.exitCode = 1
} finally {
  try { await cleanup() } finally { release?.() }
}
