import { randomBytes } from 'node:crypto'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'

for (const key of ['spawn', 'exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) {
  childProcess[key] = () => { throw new Error('Disabled in isolated replay') }
}
syncBuiltinESMExports()

process.on('disconnect', () => process.exit(0))
process.once('message', async ({ id, params: { port } }) => {
  process.channel.ref()
  try {
    const { startWebUiServer } = await import('../../../packages/web/server/index.js')
    const { createDesktopLocalClientToken } = await import('../../../packages/web/server/lib/client-auth/desktop-local-token.js')
    const desktopClientToken = createDesktopLocalClientToken()
    const server = await startWebUiServer({
      host: '127.0.0.1', port, desktopClientToken, attachSignals: false, exitOnShutdown: false,
      uiPassword: randomBytes(32).toString('base64url'),
    })
    if (server.getPort() !== port || server.httpServer.address()?.address !== '127.0.0.1') throw new Error()
    process.send({ id, result: desktopClientToken })
  } catch {
    process.send({ id, error: true })
  }
})
