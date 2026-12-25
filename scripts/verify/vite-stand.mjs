import { renameSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import process from "node:process"
import { pathToFileURL } from "node:url"

const [preferredPort, readyFile, plugin] = process.argv.slice(2)
const require = createRequire(new URL("../../packages/web/package.json", import.meta.url))
const { createServer } = await import(pathToFileURL(require.resolve("vite")).href)
const plugins = plugin ? [(await import(plugin)).default] : []
if (process.env.OPENCHAMBER_VERIFY_COLD_BABEL === "1") {
  const { coldReactBabel } = await import("./react-babel-worker.mjs")
  plugins.push(coldReactBabel())
}
const vite = await createServer({
  plugins,
  optimizeDeps: { force: true },
  server: { host: "127.0.0.1", port: Number(preferredPort), strictPort: false },
})
try {
  await vite.listen()
  const address = vite.httpServer.address()
  if (!address || typeof address === "string") throw new Error("Vite has no bound TCP port")
  writeFileSync(`${readyFile}.tmp`, String(address.port))
  renameSync(`${readyFile}.tmp`, readyFile)
  // The page asks for these modules next. Compile them while the server is still starting.
  void vite.warmupRequest("/src/main.tsx")
} catch (error) {
  await vite.close()
  throw error
}
