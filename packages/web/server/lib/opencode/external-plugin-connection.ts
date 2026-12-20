export const BRIDGE_CONNECTION_PLUGIN_HELPERS = `
// A null reason with no connection is the deliberate dormancy: a managed OpenCode
// already has OpenChamber's own plugins, and both must not register the same tools.
const readBridge = () => {
  if (process.env.OPENCHAMBER_AGENT_TOOL_URL) return { connection: null, reason: null }
  const dormant = (reason) => ({ connection: null, reason })
  try {
    const raw = fs.readFileSync(BRIDGE_FILE_PATH, "utf8")
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return dormant("the bridge file holds no object")
    if (typeof parsed.url !== "string" || !URL.canParse(parsed.url)) return dormant("the bridge file names no url")
    if (typeof parsed.token !== "string" || !parsed.token) return dormant("the bridge file names no token")
    if (!isPidAlive(parsed.pid)) return dormant("the bridge file names a dead pid (" + parsed.pid + ")")
    if (parsed.pid + ":" + parsed.instance === reusedOwner) return dormant("the pid in the bridge file (" + parsed.pid + ") now belongs to another process")
    if (!parsed.tools || typeof parsed.tools !== "object") return dormant("the bridge file names no tools")
    exemptCallbackFromProxy(parsed.url)
    return { connection: parsed, reason: null }
  } catch (error) {
    return dormant(error?.code === "ENOENT" ? "there is no bridge file" : "the bridge file could not be read")
  }
}

const resolveConnection = () => readBridge().connection

const warnDormant = (when, reason) => {
  if (reason) console.warn("[openchamber] plugin dormant " + when + ": " + reason + "; its tools are not registered while no running OpenChamber owns the bridge file")
}
`;
