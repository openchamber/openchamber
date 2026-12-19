export default {
  name: "react-lab:app",
  enforce: "post",
  configResolved(config) {
    const transform = config.plugins.find(plugin => plugin.name === "vite:react-babel")?.transform
    if (!transform?.handler) throw new Error("React Babel transform unavailable")
    const original = transform.handler
    let pending = 0, started = 0, elapsed = 0, count = 0
    const types = Object.create(null)
    let timer
    // Async transforms overlap. Measure their union, not the sum.
    transform.handler = async function (...args) {
      if (!pending++) started = performance.now()
      count++
      try {
        const result = await original.apply(this, args)
        const ext = args[1].split("?")[0].split(".").at(-1)
        const type = types[ext] ??= { calls: 0, compiler: 0, refresh: 0, skipped: 0, identical: 0 }
        type.calls++
        if (!result) type.skipped++
        if (result?.code === args[0]) type.identical++
        if (result?.code.includes("compiler-runtime")) type.compiler++
        if (result?.code.includes("$Refresh")) type.refresh++
        return result
      } finally {
        if (!--pending) {
          elapsed += performance.now() - started
          clearTimeout(timer)
          timer = setTimeout(() => {
            const { userCPUTime, systemCPUTime, maxRSS } = process.resourceUsage()
            console.log("lab-babel " + JSON.stringify({ count, activeMs: Math.round(elapsed), types,
              viteCpuMs: Math.round((userCPUTime + systemCPUTime) / 1000), vitePeakRSSKiB: maxRSS }))
          }, 50)
        }
      }
    }
  },
}
