#!/usr/bin/env node
/**
 * Measures what a CSS animation costs, in isolation.
 *
 * A continuously running animation is one of the few things an idle interface
 * keeps paying for, and the price depends entirely on whether the compositor
 * can drive the animated property. Compositor-driven properties cost a small
 * constant; everything else recalculates style on every frame, roughly an order
 * of magnitude more.
 *
 * Rather than rebuilding the application and streaming a response to answer
 * that question, this command serves a fixture page and measures each variant
 * directly, so a whole comparison takes seconds. Add a variant to
 * `perf/animation-fixture.html` to measure a property or technique that is not
 * listed yet.
 *
 * The output answers two questions the fixture is designed for:
 * - which properties are cheap to animate;
 * - whether cost scales with the number of animated elements (`--count`).
 */

import { createReadStream } from "node:fs"
import { createServer } from "node:http"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import process from "node:process"
import { acquireMacHeavyJob } from "./lib/mac-check-coordination.mjs"

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, resolveProfileDir, wait } from "./perf/cdp.mjs"
import { metricMap, round } from "./perf/metrics.mjs"
import { startFrameCount } from "./perf/frame-count.mjs"
import { createProcessCpuSampler, openBrowserClient } from "./perf/process-cpu.mjs"

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const fixturePath = join(scriptDirectory, "perf", "animation-fixture.html")
const assetDirectory = resolve(scriptDirectory, "..", "packages", "ui", "src", "assets")

const DEFAULT_VARIANTS = [
  "none",
  "transform-rotate",
  "transform-rotate-willchange",
  "transform-rotate-steps",
  "transform-stepped",
  "transform-rotate-wrapper",
  "rotate-property",
  "opacity",
  "translate",
  "scale",
  "background-position",
  "border-color",
  "box-shadow",
  "filter",
  "width",
  "ctx-button",
  "ctx-sibling-translatez",
  "ctx-filter",
  "ctx-overflow",
  "ctx-backdrop",
  "ctx-opacity",
  "ctx-transformed-parent",
  "ctx-currentcolor",
]

const HELP = `Usage: bun run profile:animation -- [options]

Measures the idle cost of CSS animations using an isolated fixture page.

Options:
  --variant <name>     Measure only this variant (repeatable)
  --count <n>          Animated elements per variant (default: 2)
  --duration <seconds> Measurement window per variant (default: 10)
  --settle <seconds>   Wait before measuring each variant (default: 3)
  --filler <n>         Static elements added to the page, to measure a variant
                       against a realistically sized document (default: 0)
  --scale <n>          Device scale factor of the page (default: 1). Set on
                       Chrome itself, because emulating it over the protocol
                       leaves the layout zoom at 1, and some animations (a
                       transform on a part of an SVG) leave the compositor only
                       at a real scale or zoom other than 1. The run fails when
                       the page reports a different ratio.
  --chrome <path>      Chrome/Chromium executable
  --profile-dir <path> Chrome profile to reuse (default: a fresh temporary
                       profile per run, removed afterwards)
  --headed             Show the browser (default: headless). Headless runs
                       without a GPU, so compare process CPU only with --headed.
  --headless-gpu       Headless with the GPU on: no window shows, and the GPU
                       process draws on the real GPU. Prints the GPU status.
  --json               Print results as JSON
  --help               Show this help

Variants live in scripts/perf/animation-fixture.html. Add one there to measure
a property or technique that is not covered.`

const parseArgs = (argv) => {
  const options = {
    variants: [],
    count: 2,
    duration: 10,
    settle: 3,
    filler: 0,
    scale: 1,
    chrome: null,
    profileDir: null,
    headless: true,
    headlessGpu: false,
    json: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === "--help") return { ...options, help: true }
    else if (value === "--headed") options.headless = false
    else if (value === "--headless-gpu") options.headlessGpu = true
    else if (value === "--json") options.json = true
    else if (value === "--variant") options.variants.push(argv[++index])
    else if (value === "--count") options.count = Number(argv[++index])
    else if (value === "--duration") options.duration = Number(argv[++index])
    else if (value === "--settle") options.settle = Number(argv[++index])
    else if (value === "--filler") options.filler = Number(argv[++index])
    else if (value === "--scale") options.scale = Number(argv[++index])
    else if (value === "--chrome") options.chrome = argv[++index]
    else if (value === "--profile-dir") options.profileDir = argv[++index]
    else throw new Error(`Unknown option: ${value}`)
  }
  if (!Number.isFinite(options.duration) || options.duration <= 0) throw new Error("--duration must be a positive number")
  if (!Number.isFinite(options.count) || options.count < 1) throw new Error("--count must be at least 1")
  if (!Number.isFinite(options.scale) || options.scale <= 0) throw new Error("--scale must be a positive number")
  if (options.variants.length === 0) options.variants = DEFAULT_VARIANTS
  return options
}

/** Serves only the fixture, on an ephemeral loopback port. */
const startFixtureServer = () => new Promise((resolvePromise, reject) => {
  const server = createServer((request, response) => {
    // The activity masks the app ships, so variants measure the real images.
    const asset = /^\/assets\/([\w-]+\.png)$/.exec(new URL(request.url ?? "/", "http://fixture").pathname)?.[1]
    if (asset) {
      response.writeHead(200, { "content-type": "image/png" })
      createReadStream(join(assetDirectory, asset)).on("error", () => response.destroy()).pipe(response)
      return
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    createReadStream(fixturePath).pipe(response)
  })
  server.on("error", reject)
  server.listen(0, "127.0.0.1", () => {
    const address = server.address()
    if (!address || typeof address === "string") {
      server.close()
      reject(new Error("Could not bind the fixture server"))
      return
    }
    resolvePromise({ server, port: address.port })
  })
})

const measureVariant = async (client, browserClient, url, options) => {
  const loaded = client.once("Page.loadEventFired", 30_000)
  await client.send("Page.navigate", { url })
  await loaded
  await wait(options.settle * 1000)

  // The cost of some animations depends on the scale, so a page at another one
  // would report a clean number for the wrong thing.
  const { result: ratio } = await client.send("Runtime.evaluate", { expression: "window.devicePixelRatio", returnByValue: true })
  if (Math.abs(Number(ratio.value) - options.scale) > 0.01) {
    throw new Error(`The page reports a device pixel ratio of ${ratio.value}, not the requested ${options.scale}.`)
  }

  // A composited animation costs the main thread nothing and still makes the
  // compositor and the GPU process draw every frame, so main-thread counters
  // alone would call it free. Process CPU is the figure a user sees.
  const processCpu = createProcessCpuSampler({ browserClient, serverProcesses: [] })
  const before = metricMap((await client.send("Performance.getMetrics")).metrics)
  await processCpu.sample()
  const frameCount = await startFrameCount(client)
  const startedAt = Date.now()
  await wait(options.duration * 1000)
  const elapsedSeconds = (Date.now() - startedAt) / 1000
  await processCpu.sample()
  const { framesPerSecond } = await frameCount.stop()
  const after = metricMap((await client.send("Performance.getMetrics")).metrics)
  const cpu = processCpu.summarize()
  const cpuOf = (type) => round(cpu.processes
    .filter((entry) => entry.label === `chrome ${type}`)
    .reduce((total, entry) => total + entry.averagePercent, 0))

  const delta = (name) => Number(after[name] ?? 0) - Number(before[name] ?? 0)
  return {
    framesPerSecond,
    recalcStylePerSecond: round(delta("RecalcStyleCount") / elapsedSeconds),
    layoutsPerSecond: round(delta("LayoutCount") / elapsedSeconds),
    mainThreadBusyPercent: round((delta("TaskDuration") / elapsedSeconds) * 100),
    recalcStyleMsPerSecond: round((delta("RecalcStyleDuration") / elapsedSeconds) * 1000),
    rendererCpuPercent: cpuOf("renderer"),
    gpuCpuPercent: cpuOf("GPU"),
    totalCpuPercent: cpu.totalAveragePercent,
  }
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }

  using coordination = { [Symbol.dispose]: await acquireMacHeavyJob("profile") }
  const chrome = resolveChrome(options.chrome)
  const { server, port: fixturePort } = await startFixtureServer()
  const debuggingPort = await reservePort()
  const profile = resolveProfileDir(options.profileDir, "animation")
  const chromeProcess = launchChrome({
    chrome,
    profileDir: profile.dir,
    port: debuggingPort,
    // Plain headless adds --disable-gpu, which moves compositing to the CPU.
    headless: options.headless && !options.headlessGpu,
    extraArgs: [
      ...(options.headlessGpu ? ["--headless=new", "--enable-gpu", "--ignore-gpu-blocklist"] : []),
      ...(options.scale === 1 ? [] : [`--force-device-scale-factor=${options.scale}`]),
    ],
  })

  let client
  let browserClient
  const results = []
  try {
    const target = await createPageTarget(debuggingPort)
    client = new CdpClient(target.webSocketDebuggerUrl)
    await client.connect()
    browserClient = await openBrowserClient(debuggingPort)
    await Promise.all([
      client.send("Page.enable"),
      client.send("Runtime.enable"),
      client.send("Performance.enable"),
    ])
    // 0 keeps the scale Chrome was launched with.
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1200, height: 800, deviceScaleFactor: options.scale === 1 ? 1 : 0, mobile: false,
    })

    if (options.headlessGpu) {
      const { gpu } = await browserClient.send("SystemInfo.getInfo")
      const status = gpu?.featureStatus ?? {}
      console.log(`GPU: ${gpu?.devices?.[0]?.deviceString ?? "unknown"}; compositing ${status.gpu_compositing}, raster ${status.rasterization}`)
    }
    console.log(`Measuring ${options.variants.length} variants, ${options.count} element(s) each, ${options.duration}s per variant, device scale ${options.scale}.\n`)
    for (const variant of options.variants) {
      const url = `http://127.0.0.1:${fixturePort}/?variant=${encodeURIComponent(variant)}&count=${options.count}&filler=${options.filler}`
      const measured = await measureVariant(client, browserClient, url, options)
      results.push({ variant, ...measured })
      if (!options.json) {
        console.log(
          `${variant.padEnd(30)} frames/s ${String(measured.framesPerSecond).padStart(6)}`
          + `   recalc/s ${String(measured.recalcStylePerSecond).padStart(8)}`
          + `   layout/s ${String(measured.layoutsPerSecond).padStart(6)}`
          + `   busy% ${String(measured.mainThreadBusyPercent).padStart(6)}`
          + `   cpu% renderer ${String(measured.rendererCpuPercent).padStart(6)}`
          + `  gpu ${String(measured.gpuCpuPercent).padStart(6)}`
          + `  all ${String(measured.totalCpuPercent).padStart(6)}`,
        )
      }
    }

    if (options.json) {
      console.log(JSON.stringify({ count: options.count, durationSeconds: options.duration, scale: options.scale, results }, null, 2))
      return
    }

    const baseline = results.find((entry) => entry.variant === "none")
    if (baseline) {
      console.log(
        `\nA still page costs ${baseline.recalcStylePerSecond} style recalculations per second.`
        + " Compositor-driven properties add a small constant; anything far above that recalculates every frame.",
      )
    }
  } finally {
    client?.close()
    browserClient?.close()
    if (!chromeProcess.killed) chromeProcess.kill("SIGTERM")
    profile.removeAfter(chromeProcess)
    server.close()
  }
}

main().catch((error) => {
  console.error(`Animation profiling failed: ${error.message}`)
  process.exitCode = 1
})
