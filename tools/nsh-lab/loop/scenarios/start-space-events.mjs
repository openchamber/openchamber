// Events of the main stream that no session owns: a new OpenCode version, and an isolated space that changed.
const VERSION = "99.1.2"
const SPACES = "/api/openchamber/spaces"
const spaceReads = async (net, since) => (await net.log()).filter(([at, method, url]) => at >= since && method === "GET" && url.split("?")[0] === SPACES).length

export const scenarios = [{
  name: "update and space events",
  run: async (side, { net, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    await wait(9000)
    note("offered before the event", (await side.find({ contains: VERSION })).length > 0)
    await net.fault({ match: "/api/opencode/upgrade-status", method: "GET", status: 200, body: { available: true, currentVersion: "2.0.0", latestVersion: VERSION, upgrade: { supported: true } } })
    note("streams told", (await net.say({ id: "evt_lab_1", type: "installation.update-available", data: { version: VERSION } })).count > 0)
    await wait(2500)
    note("offered after the event", (await side.find({ contains: VERSION })).length > 0)
    await shot("update")
    for (const [name, event] of [
      ["setup", { type: "openchamber:space-setup", properties: { spaceId: "a1b2c3d4e5f6" } }],
      ["progress of an unknown space", { type: "openchamber:space-progress", properties: { spaceId: "a1b2c3d4e5f6", step: "creating", failure: null } }],
      ["title of an unknown space", { type: "openchamber:space-task-title.updated", properties: { spaceId: "a1b2c3d4e5f6", taskTitle: null } }],
    ]) {
      const since = Date.now()
      await net.say(event)
      await wait(1500)
      note(`spaces read again after ${name}`, await spaceReads(net, since))
    }
  },
}]
