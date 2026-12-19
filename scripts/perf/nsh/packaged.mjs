import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { repo } from './isolation.mjs'

const source = join(repo, 'packages/electron/dist/mac-arm64/OpenChamber.app')
const resources = 'Contents/Resources'
const version = (file, field) => execFileSync('/usr/bin/plutil', ['-extract', field, 'raw', file], { encoding: 'utf8' }).trim()
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex')

function bindings(dir) {
  const chunks = readdirSync(dir)
  return [
    ['useProjectsStore', { entityById: 'useGlobalSessionsStore', currentSessionId: 'useSessionUIStore',
      activeProjectId: 'useProjectsStore', foldersMap: 'useSessionFoldersStore' }],
    ['main', { contextPanelByDirectory: 'useUIStore' }],
  ].map(([prefix, fields]) => {
    const files = chunks.filter(name => name.startsWith(`${prefix}-`) && name.endsWith('.js')
      && readFileSync(join(dir, name), 'utf8').includes(`.getState().${Object.keys(fields)[0]}`))
    if (files.length !== 1) throw new Error('asset')
    const code = readFileSync(join(dir, files[0]), 'utf8')
    const expose = Object.entries(fields).map(([field, store]) => {
      const references = new Set(Array.from(code.matchAll(new RegExp(`([a-zA-Z_$][\\w$]*)\\.getState\\(\\)\\.${field}\\b`, 'g')), m => m[1]))
      if (references.size !== 1) throw new Error('bindings')
      return `;(globalThis.__nsh ??= {}).${store} = ${[...references][0]};`
    })
    return { name: files[0], code: `${code}\n${expose.join('\n')}\n` }
  })
}

export function inspectPackage(root) {
  if (realpathSync(source) !== source || statSync(source).dev !== statSync(root).dev) throw new Error('volume')
  const base = join(source, resources)
  const ui = join(base, 'web-dist')
  const edits = bindings(join(ui, 'assets'))
  const framework = 'Contents/Frameworks/Electron Framework.framework/Resources/Info.plist'
  const electron = version(join(source, framework), 'CFBundleVersion')
  const template = join(repo, 'packages/electron/node_modules/electron/dist/Electron.app/Contents/Info.plist')
  if (version(template, 'CFBundleShortVersionString') !== electron) throw new Error('electron')
  const index = join(ui, 'index.html')
  const probe = join(root, 'clone-check.html')
  execFileSync('/bin/cp', ['-c', index, probe])
  if (hash(index) !== hash(probe)) throw new Error('clone')
  return {
    version: version(join(source, 'Contents/Info.plist'), 'CFBundleShortVersionString'), electron,
    asar: hash(join(base, 'app.asar')), index: hash(index),
    instrumentedBytes: edits.reduce((n, entry) => n + Buffer.byteLength(entry.code), 0),
  }
}

export function cloneAssets(root) {
  const info = inspectPackage(root)
  const clone = join(root, 'Snapshot.app')
  execFileSync('/bin/cp', ['-cR', source, clone])
  const dist = join(clone, resources, 'web-dist')
  const dir = join(dist, 'assets')
  if (realpathSync(dir) !== dir || hash(join(dist, 'index.html')) !== info.index) throw new Error('clone')
  for (const { name, code } of bindings(dir)) {
    const file = join(dir, name)
    if (realpathSync(file) !== file || statSync(file).nlink !== 1) throw new Error('asset')
    writeFileSync(file, code)
  }
  return { dist, info }
}
