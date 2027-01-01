import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

// The package launcher runs a shell, checksum tool and Core discovery. Check
// the package in the driver so Seatbelt can allow just the native image.
export async function bloodPackage() {
  const path = process.env.OPENCHAMBER_DESKTOP_BLOOD_ROOT || process.env.OPENCHAMBER_HMR_BLOOD
  if (!path || !isAbsolute(path)) throw new Error('Blood package')
  const base = realpathSync(path)
  const executable = join(base, 'libexec/server')
  let verified = false
  for (const line of readFileSync(join(base, 'SHA256SUMS'), 'utf8').trimEnd().split('\n')) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line)
    if (!match) throw new Error('manifest')
    const file = resolve(base, match[2])
    if (!file.startsWith(`${base}/`) || realpathSync(file) !== file) throw new Error('package path')
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(file)) hash.update(chunk)
    if (hash.digest('hex') !== match[1]) throw new Error('checksum')
    if (file === executable) verified = true
  }
  if (!verified) throw new Error('server')
  return { base, executable, version: readFileSync(join(base, 'libexec/version'), 'utf8').trim() }
}

export function serverEnvironment({ root, profile, directory, dist, stream, version }) {
  const origin = new URL(stream.url)
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:' || !origin.port || !stream.password) throw new Error('fixture')
  // Start in the mapped lead folder. Other projects require their own grants.
  const projects = join(root, 'home/projects')
  if (!directory || realpathSync(directory) !== directory || !(directory === projects || directory.startsWith(`${projects}/`))) throw new Error('replay project')
  return {
    OPENSSL_CONF: '/dev/null', OPENCHAMBER_VERSION: version,
    OPENCHAMBER_LOCAL_DIRECTORY: directory,
    OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_DIST: dist,
    OPENCHAMBER_LOCAL_TOKEN: `oc_client_desktop_${randomBytes(32).toString('base64url')}`,
    OPENCHAMBER_LOCAL_UI_PASSWORD: randomBytes(32).toString('hex'),
    OPENCHAMBER_RELAY_HOST: 'off',
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: origin.port,
    OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: `Basic ${Buffer.from(`opencode:${stream.password}`).toString('base64')}`,
  }
}

export async function ready(child, port) {
  const origin = `http://127.0.0.1:${port}`
  const lines = createInterface({ input: child.stderr })
  const timer = setTimeout(() => lines.close(), 60000)
  try {
    for await (const line of lines) {
      if (line !== `Listening on ${origin}`) continue
      const response = await fetch(`${origin}/health`, { redirect: 'error', signal: AbortSignal.timeout(3000) })
      if (response.ok && (await response.json()).runtime === 'desktop' && child.exitCode === null) return
      break
    }
    throw new Error('Blood startup')
  } finally {
    clearTimeout(timer)
    lines.close()
    child.stderr.resume()
  }
}
