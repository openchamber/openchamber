import { createRequire } from "node:module"
import { dirname, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { MessageChannel, Worker, receiveMessageOnPort, workerData } from "node:worker_threads"

// Run the installed plugin with the stand's Babel setup. Keep the hook and its
// imports in the worker for the whole first visit, then release its heap.
async function serve({ port, setup, config }) {
  const require = createRequire(new URL("../../packages/web/package.json", import.meta.url))
  const { reactCompilerPreset } = await import(pathToFileURL(require.resolve("@vitejs/plugin-react")).href)
  const { default: compiler } = await import(pathToFileURL(require.resolve("@rolldown/plugin-babel")).href)
  const babel = await compiler({ presets: [reactCompilerPreset(setup)] })
  babel.configResolved({ ...config, plugins: [] })
  // The compiler runs only for browser modules, so this is the one environment that reaches the hook.
  const environment = { name: "client", config: { consumer: "client" } }
  babel.applyToEnvironment(environment)
  const context = { environment, error(error) { throw error } }
  let tail = Promise.resolve()
  port.on("message", ({ code, id }) => {
    tail = tail.then(async () => {
      try {
        port.postMessage(await babel.transform.handler.call(context, code, id))
      } catch {
        // The original hook reproduces the error with Vite's context and stack.
        port.postMessage(null)
      }
    })
  })
}

if (workerData?.reactBabel) await serve(workerData.reactBabel)

export function coldReactBabel() {
  let worker, port, idle, stopping
  const pending = []
  function close() {
    if (!stopping) {
      clearTimeout(idle)
      port?.close()
      for (const resolve of pending.splice(0)) resolve(null)
      stopping = worker?.terminate() ?? Promise.resolve()
    }
    return stopping
  }
  function receive(result) {
    pending.shift()?.(result)
    if (!pending.length && !stopping) idle = setTimeout(close, 3000).unref()
  }
  function start(setup, config) {
    const { port1, port2 } = new MessageChannel()
    port = port1
    worker = new Worker(new URL(import.meta.url), {
      workerData: { reactBabel: { setup, config, port: port2 } },
      transferList: [port2],
    })
    port.on("message", receive)
    worker.once("error", close)
    worker.once("exit", close)
  }
  return {
    name: "verify:cold-react-babel",
    enforce: "post",
    configResolved(config) {
      const api = config.plugins.find(plugin => plugin.name === "openchamber:react-babel-cache")?.api
      if (!api || config.command !== "serve" || config.plugins.some(plugin => plugin.api?.reactBabel)) return
      const { root, base, command, isProduction } = config
      const options = { root, base, command, isProduction, server: { hmr: config.server.hmr !== false },
        experimental: { bundledDev: config.experimental.bundledDev } }
      const packages = dirname(root) + sep
      const original = api.transformMiss
      let misses = 0
      api.transformMiss = async function (code, id, flags) {
        // Vite can start hundreds of transforms before Node dispatches a queued
        // message. Drain completed jobs here so the worker can take another.
        if (!stopping && ++misses >= 8 && code.length >= 1000 && id.startsWith(packages)) {
          try {
            if (!worker) start(api.setup, options)
            while (pending.length) {
              const reply = receiveMessageOnPort(port)
              if (!reply) break
              receive(reply.message)
            }
            if (pending.length < 2) {
              clearTimeout(idle)
              const job = Promise.withResolvers()
              pending.push(job.resolve)
              port.postMessage({ code, id })
              const result = await job.promise
              if (result) return result
            }
          } catch {
            await close()
          }
        }
        return original.call(this, code, id, flags)
      }
    },
    closeBundle: close,
  }
}
