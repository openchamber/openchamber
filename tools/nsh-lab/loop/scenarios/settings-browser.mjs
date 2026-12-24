// Settings pages that need the browser: permission and push in Notifications, the QR code in External tunnel.
const browser = (permission) => `(() => {
  const page = window.top
  const state = page.__push ??= { permission: ${JSON.stringify(permission)}, registered: false, subscribed: false, calls: [] }
  Object.defineProperty(Notification, "permission", { configurable: true, get: () => state.permission })
  Notification.requestPermission = async () => { state.calls.push("ask"); return state.permission = "granted" }
  const subscription = {
    endpoint: "https://push.example.test/1",
    unsubscribe: async () => { state.subscribed = false; state.calls.push("unsubscribe"); return true },
    toJSON: () => ({ endpoint: "https://push.example.test/1", keys: { p256dh: "p", auth: "a" } }),
  }
  const registration = {
    active: { state: "activated" }, installing: null, waiting: null, update: async () => undefined,
    pushManager: {
      getSubscription: async () => state.subscribed ? subscription : null,
      subscribe: async () => { state.subscribed = true; state.calls.push("subscribe"); return subscription },
    },
  }
  const workers = ServiceWorkerContainer.prototype
  workers.getRegistration = async () => state.registered ? registration : undefined
  workers.register = async (url) => { state.registered = true; state.calls.push("register " + url); return registration }
})()`

const openPage = async (side, state, slug, permission = "default") => {
  await side.page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: browser(permission) })
  await side.open(state, `?session=${state.sessions.main}&settings=${slug}`)
}
const shown = async (side, text) => (await side.find({ text })).length > 0
const until = async (wait, check) => { for (let i = 0; i < 50 && !await check(); i++) await wait(100); return check() }
// React registers its worker when the page opens, NSH when push is turned on, so its place in the order is left out.
const CODE = { sel: `img[alt="Tunnel connect QR code"], [aria-label="Tunnel connect QR code"]` }
const calls = async (side) => (await side.evaluate("window.top.__push.calls")).filter((call) => !call.startsWith("register"))
const pushRequests = async (net) => (await net.log()).filter(([, , path]) => path.includes("/api/push/subscribe")).map(([, method]) => method)

export const scenarios = [{
  name: "notifications", setup: async ({ net }) => {
    await net.fault({ match: "/api/push/vapid-public-key", status: 200, body: { publicKey: "AQID" } })
    await net.fault({ match: "/api/push/subscribe", status: 200, body: { ok: true } })
  }, run: async (side, { net, note, shot, state, wait }) => {
    await openPage(side, state, "notifications")
    await side.waitText("Background push notifications", { timeoutMs: 30_000 }); await wait(2000)
    note("before permission", [await shown(side, "Notification events"), await shown(side, "Send test notification")])
    await shot("before")
    await side.click({ label: "Enable push notifications" })
    note("push is on", await until(wait, async () => (await calls(side)).includes("subscribe")))
    await wait(800)
    note("calls after turning push on", await calls(side))
    await side.click({ label: "Enable push notifications" })
    note("push is off", await until(wait, async () => (await calls(side)).includes("unsubscribe")))
    await wait(800)
    note("calls after turning push off", await calls(side))
    note("what the server was told", await pushRequests(net))
    await side.click({ label: "Enable notifications" }); await wait(1000)
    note("after permission", [await shown(side, "Notification events"), await shown(side, "Send test notification")])
    await side.wheel({ text: "Notification delivery" }, { y: 3000 }); await wait(1000)
    const { x, cy } = (await side.find({ text: "Title" })).at(-1)
    await side.click({ x: x + 40, y: cy + 24 }); await wait(300)
    for (const key of ["a", "b", "c"]) { await side.press(key); await wait(200) }
    note("typed into a template", (await side.evaluate(`(() => { const deep = (root) => root.activeElement?.shadowRoot ? deep(root.activeElement.shadowRoot) : root.activeElement; return deep(document)?.value })()`))?.slice(-3))
    await shot("after")
  },
}, {
  name: "notifications refused", run: async (side, { note, shot, state, wait }) => {
    await openPage(side, state, "notifications", "denied")
    await side.waitText("Background push notifications", { timeoutMs: 30_000 }); await wait(2000)
    note("says so", (await side.texts()).filter(({ text }) => /permission|denied|blocked/i.test(text ?? "")).map(({ text }) => text))
    await shot("refused")
  },
}, {
  name: "tunnel code", setup: async ({ net }) => {
    await net.fault({ match: "/api/openchamber/tunnel/check", status: 200, body: { available: true, provider: "cloudflare", version: "2026.1.0" } })
    await net.fault({ match: "/api/openchamber/tunnel/start", status: 200, body: {
      ok: true, url: "https://example.trycloudflare.com", connectUrl: "https://example.trycloudflare.com/connect?token=abc",
      bootstrapExpiresAt: 4102444800000, activeTunnelMode: "quick", mode: "quick", activeSessions: [], localPort: 3000,
    } })
  }, run: async (side, { note, shot, state, wait }) => {
    await openPage(side, state, "tunnel")
    await side.waitText("Tunnel type", { timeoutMs: 30_000 }); await wait(2000)
    await side.click({ text: "Start tunnel" }); await wait(3000)
    const code = () => side.find(CODE)
    note("the code is drawn", await until(wait, async () => (await code()).length > 0))
    note("its size", await side.evaluate(`(() => { const box = window.__kit.find(${JSON.stringify(CODE)}).at(-1).getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height)] })()`))
    await shot("code")
  },
}]
