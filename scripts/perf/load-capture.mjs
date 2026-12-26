#!/usr/bin/env node
/**
 * Records the event stream of a perf stand whose agents work, and the status
 * reads that go with it, for `dist-proxy.mjs --replay`. The frames hold the
 * stand's fixture text only; never point it at a server people work in.
 *
 *   node scripts/perf/load-capture.mjs --url http://127.0.0.1:4799 --seconds 240 --output tmp/load-recording
 */

import { createWriteStream, mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import process from "node:process"

const options = {}
for (let index = 2; index < process.argv.length; index += 2) options[process.argv[index].slice(2)] = process.argv[index + 1]
if (!options.url || !options.output) {
  console.error("Usage: node scripts/perf/load-capture.mjs --url <stand url> --output <directory> [--seconds <n>]")
  process.exit(1)
}
const output = resolve(options.output)
const seconds = Number(options.seconds ?? 240)
mkdirSync(output, { recursive: true })

const socketUrl = new URL("/api/global/event/ws", options.url)
socketUrl.protocol = socketUrl.protocol.replace("http", "ws")
const file = createWriteStream(join(output, "frames.tsv"))
const startedAt = Date.now()
let frames = 0
const socket = new WebSocket(socketUrl)
socket.onmessage = ({ data }) => {
  frames += 1
  file.write(`${Date.now() - startedAt}\t${data}\n`)
}
socket.onclose = () => {
  console.error("The event stream closed early; the recording is not usable.")
  process.exit(1)
}
writeFileSync(join(output, "started-at"), String(startedAt))
for (const [route, name] of [["/api/sessions/status", "sessions-status"], ["/api/session-activity", "session-activity"], ["/api/session/active", "session-active"]]) {
  const answer = await fetch(new URL(route, options.url))
  if (!answer.ok) throw new Error(`${route} answered ${answer.status}`)
  writeFileSync(join(output, `${name}.json`), await answer.text())
}
setTimeout(() => file.end(() => {
  console.log(`${frames} frames in ${seconds} s, saved to ${output}`)
  process.exit()
}), seconds * 1000)
