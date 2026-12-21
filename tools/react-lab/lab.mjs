import { mkdirSync, realpathSync } from 'node:fs'
import { connect } from 'node:net'
import { join, resolve } from 'node:path'
import { once } from 'node:events'

const [command, ...args] = process.argv.slice(2)
const usage = `node tools/react-lab/lab.mjs start <switch|tree|scene.jsx> <new-directory> [--headed]
node tools/react-lab/lab.mjs <after|snap|replay|focus|close> <directory>
node tools/react-lab/lab.mjs app [--keep] [--headed] [--measure] [--cold] [--view chat|diff|split] [--out <new-directory>]`

async function run() {
  if (!command || command === '--help') return console.log(usage)
  if (command === 'app') {
    const entry = join(import.meta.dirname, 'app/index.mjs')
    process.argv = [process.execPath, entry, ...args]
    await import('./app/index.mjs')
    return
  }
  if (command === 'start' && args.length >= 2 && (args.length === 2 || (args.length === 3 && args[2] === '--headed'))) {
    const scene = realpathSync(['switch', 'tree'].includes(args[0]) ? join(import.meta.dirname, `scenes/${args[0]}.jsx`) : args[0])
    if (!/\.[jt]sx?$/.test(scene)) throw Error('Expected a JS or TS scene module')
    const output = resolve(args[1])
    mkdirSync(output, { mode: 0o700 })
    const { start } = await import('./stand.mjs')
    return start(scene, output, args[2] === '--headed')
  }
  if (!['after', 'snap', 'replay', 'focus', 'close'].includes(command) || args.length !== 1) throw Error(usage)
  process.chdir(args[0])
  const socket = connect('./control.sock')
  socket.setTimeout(45_000, () => socket.destroy(Error('Lab command timed out')))
  await once(socket, 'connect')
  socket.write(command + '\n')
  let answer = ''
  for await (const chunk of socket.setEncoding('utf8')) answer += chunk
  const result = JSON.parse(answer)
  console.log(JSON.stringify(result))
  if (result.error) process.exitCode = 1
}

run().catch(error => {
  console.error(JSON.stringify({ error: error.message }))
  process.exitCode = 1
})
