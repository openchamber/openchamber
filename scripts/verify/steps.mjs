import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { wait } from "../perf/cdp.mjs"
import { DEEP_QUERY } from "./browser.mjs"
import { PROFILE_KEYS, gitIn } from "./stand.mjs"
import { fixtureCommand } from "../perf/shell-command.mjs"

const DEFAULT_TIMEOUT_MS = 20_000
const SHORTCUT_MODULE_URL = `/@fs/${fileURLToPath(new URL("../../packages/ui/src/lib/shortcuts/index.ts", import.meta.url)).replaceAll("\\", "/")}`
const READY_TIMEOUT_MS = 120_000
const READY = `!document.getElementById("initial-loading") && !!document.querySelector('[data-chat-input] .cm-content[contenteditable="true"]')`
const PHONE_READY = `!document.getElementById("initial-loading") && !!document.querySelector('button[aria-label="Open sessions and projects"]')`
const EDITOR_TEXT = `((element) => {
  if (!element) return null
  return [...element.querySelectorAll(".cm-line")].map((line) => {
    let text = ""
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) if (!walker.currentNode.parentElement.closest(".cm-placeholder")) text += walker.currentNode.nodeValue
    return text
  }).join("\\n")
})`

export class StepFailure extends Error {}

const fail = (message) => { throw new StepFailure(message) }

const fillOnce = (template, step, vars) => template.replace(/\{(\w+)\}/g, (_, key) => {
  const raw = step[key]
  if (raw === undefined && vars[key] === undefined) fail(`target needs "${key}" but the step has none`)
  return String(raw === undefined ? vars[key] : vars[raw] ?? raw)
})

const fill = (template, step, vars) => {
  const once = fillOnce(template, step, vars)
  return once === template ? once : fillOnce(once, step, vars)
}

const resolveTarget = (step, ctx) => {
  const entry = ctx.vocabulary[step.on]
  if (!entry) fail(`"${step.on}" is not in the vocabulary`)
  return {
    selector: fill(entry.selector, step, ctx.vars),
    text: step.text ?? entry.text ?? null,
    exact: Boolean(step.exact),
    index: step.index ?? 0,
    inView: Boolean(step.inView),
    noScroll: Boolean(step.inView),
    pathText: Boolean(step.pathText),
  }
}

const describe = (step) => `${step.on}${step.text ? ` "${step.text}"` : ""}`

const sessionId = (step, ctx) => {
  const id = ctx.vars[step.session] ?? step.session
  if (!id) fail("the step names no session")
  return id
}

const timeoutOf = (step) => step.timeout ? step.timeout * 1000 : DEFAULT_TIMEOUT_MS

const projectPath = (ctx, file) => join(ctx.stand.project, file)

const waitForReady = async (ctx, subsession = false) => {
  const condition = subsession
    ? [ "chat.parent", "chat.readOnlyBanner" ].map((on) =>
      `!!document.querySelector(${JSON.stringify(resolveTarget({ on }, ctx).selector)})`).join(" && ")
    : ctx.page.phone ? PHONE_READY : READY
  const ready = await ctx.page.poll(condition, READY_TIMEOUT_MS)
  if (!ready) fail(subsession ? "the app did not show the subagent's read-only chat" : "the app did not show its composer")
  await ctx.page.moveMouseAway()
}

const sessionStatus = async (ctx, id) => {
  try {
    if (ctx.stand.bloodRoot) {
      const response = await ctx.stand.request(`${ctx.stand.apiUrl}/api/sessions/status`, { signal: AbortSignal.timeout(2000) })
      if (!response.ok) return `unknown (${response.status})`
      const snapshot = await response.json()
      return snapshot.sessions?.[id]?.status ?? (snapshot.complete && snapshot.sessions ? "idle" : "unknown")
    }
    return ctx.stand.cli(["status", "--session", id]).sessionStatus?.type ?? "idle"
  } catch (error) {
    return `unknown (${error.message.slice(0, 120)})`
  }
}

const visibleState = async (ctx, target) => ctx.page.evaluate(`(() => {
  const all = ${ctx.page.query({ ...target, all: true, inView: false })}.length
  const shown = ${ctx.page.query(target)}
  return { all, shown: shown.length, texts: shown.slice(0, 4).map((element) => (element.innerText ?? "").trim().replace(/\\s+/g, " ").slice(0, 80)), disabled: shown.map((element) => element.disabled === true || element.getAttribute("aria-disabled") === "true") }
})()`)

const SEE_CHECK = (step) => (state) => {
  if (step.count !== undefined && state.shown !== step.count) return false
  if (step.count === undefined && state.shown === 0) return false
  if (step.disabled !== undefined && !state.disabled.slice(0, Math.max(1, state.shown)).every((value) => value === step.disabled)) return false
  return true
}

const waitForState = async (ctx, target, check, timeoutMs) => {
  const deadline = Date.now() + timeoutMs
  let state = await visibleState(ctx, target)
  while (!check(state) && Date.now() < deadline) {
    await wait(150)
    state = await visibleState(ctx, target)
  }
  return { ok: check(state), state }
}

const stateLine = (state) => `${state.shown} visible of ${state.all} matching${state.texts.length ? `: ${state.texts.map((text) => JSON.stringify(text)).join(", ")}` : ""}`

const expectText = (actual, step, what) => {
  if (step.equals !== undefined && actual !== step.equals) return `${what} is ${JSON.stringify(actual)}, expected ${JSON.stringify(step.equals)}`
  if (step.contains !== undefined && !actual.includes(step.contains)) return `${what} ${JSON.stringify(actual.slice(0, 200))} does not contain ${JSON.stringify(step.contains)}`
  if (step.containsLines !== undefined && !actual.replaceAll("\r\n", "\n").includes(step.containsLines.join("\n"))) return `${what} ${JSON.stringify(actual.slice(0, 200))} does not contain consecutive lines ${JSON.stringify(step.containsLines)}`
  return null
}

// Files a step hands to the page (a drop from the desktop, a file picker),
// written next to the scenario's artifacts, outside the project.
const scratchFiles = (files, ctx) => files.map(({ name, content, base64 }) => {
  const file = join(ctx.dir, "scratch", name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, base64 === undefined ? (Array.isArray(content) ? content.join("\n") : content) : Buffer.from(base64, "base64"))
  return file
})

const ACTIONS = {
  async "toast.dismiss"(step, ctx, deadline = Date.now() + timeoutOf(step)) {
    const target = resolveTarget({ on: "toast.close" }, ctx)
    // An unrelated update notice may be absent on hosts already at the latest version.
    while (true) {
      const count = (await visibleState(ctx, target)).shown
      if (count === 0) return
      if (Date.now() >= deadline) fail("the toasts did not close")
      const point = await ctx.page.click(target, Math.max(1, deadline - Date.now()))
      if (!point?.hits && (await visibleState(ctx, target)).shown > 0) fail("the toast's Close button could not be clicked")
      const { ok } = await waitForState(ctx, target, (state) => state.shown < count, Math.max(1, deadline - Date.now()))
      if (!ok) fail("the toast did not close")
    }
  },
  async "clipboard.permission"(step, ctx) {
    if (!["granted", "denied", "prompt"].includes(step.state)) fail("clipboard.permission needs state granted, denied or prompt")
    await ctx.page.client.send("Browser.setPermission", {
      permission: { name: "clipboard-read" },
      setting: step.state,
      origin: ctx.stand.uiUrl,
      browserContextId: ctx.page.browserContextId,
    })
  },
  async "terminal.expect"(step, ctx) {
    const target = resolveTarget(step, ctx)
    const deadline = Date.now() + timeoutOf(step)
    let actual = ""
    do {
      await ctx.page.evaluate("navigator.clipboard.writeText('verify: no terminal selection')")
      if (await ctx.page.copyVisibleTerminal(target, Math.max(1, deadline - Date.now()))) {
        actual = await ctx.page.evaluate("navigator.clipboard.readText()")
        if (actual !== "verify: no terminal selection" && !expectText(actual, step, "the visible terminal")) return
      }
      await wait(150)
    } while (Date.now() < deadline)
    fail(expectText(actual, step, "the visible terminal") ?? "the terminal had no selectable output")
  },
  async "terminal.select"(step, ctx) {
    if (!await ctx.page.selectVisibleTerminal(resolveTarget(step, ctx), timeoutOf(step))) fail("the terminal had no selectable grid")
  },
  async "session.create"(step, ctx) {
    if (step.parent || ctx.stand.bloodRoot) {
      const parentID = step.parent ? sessionId({ session: step.parent }, ctx) : undefined
      const response = await (ctx.stand.request ?? fetch)(`${ctx.stand.apiUrl}/api/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          parentID,
          title: step.title ?? `verify ${step.as}`,
          location: ctx.stand.bloodRoot ? { directory: ctx.stand.project } : undefined,
        }),
        signal: AbortSignal.timeout(timeoutOf(step)),
      })
      if (!response.ok) fail(`creating the session answered ${response.status}`)
      const { data } = await response.json()
      ctx.vars[step.as] = data.id
      return
    }
    const created = ctx.stand.cli(["create", "--title", step.title ?? `verify ${step.as}`])
    ctx.vars[step.as] = created.sessionId
  },
  async "session.seedMetadata"(step, ctx) {
    const id = Object.hasOwn(ctx.vars, step.session) ? ctx.vars[step.session] : null
    if (!id?.startsWith("ses_")) fail("session.seedMetadata needs a session created by this scenario")
    const response = await (ctx.stand.request ?? fetch)(`${ctx.stand.apiUrl}/api/openchamber/sessions/${encodeURIComponent(id)}/metadata`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ patch: step.patch }),
      signal: AbortSignal.timeout(timeoutOf(step)),
    })
    if (!response.ok) fail(`seeding session metadata answered ${response.status}`)
    await response.body?.cancel()
  },
  async "session.notice"(step, ctx) {
    if (!step.text || !step.description) fail("session.notice needs text and description")
    const response = await (ctx.stand.request ?? fetch)(`${ctx.stand.apiUrl}/api/session/${encodeURIComponent(sessionId(step, ctx))}/synthetic`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: step.text, description: step.description, delivery: "steer", resume: false }),
      signal: AbortSignal.timeout(timeoutOf(step)),
    })
    if (!response.ok) fail(`the session notice answered ${response.status}`)
    await response.body?.cancel()
  },
  async "session.send"(step, ctx) {
    if (ctx.stand.bloodRoot) {
      const id = sessionId(step, ctx)
      const [providerID, ...model] = (step.model ?? ctx.defaultModel).split("/")
      const session = `${ctx.stand.apiUrl}/api/session/${encodeURIComponent(id)}`
      const signal = AbortSignal.timeout((step.timeout ?? 90) * 1000)
      const post = async (action, body) => {
        const response = await ctx.stand.request(`${session}/${action}`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
          signal,
        })
        if (!response.ok) fail(`session ${action} answered ${response.status}`)
        return response
      }
      await post("model", { model: { id: model.join("/"), providerID } })
      if (step.goal) {
        const objective = await ctx.stand.request(`${ctx.stand.apiUrl}/api/goals/objective/${encodeURIComponent(id)}`, {
          method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: step.prompt }),
        })
        if (!objective.ok) fail(`setting the goal objective answered ${objective.status}`)
        const now = Date.now()
        const goal = { id: `goal_${crypto.randomUUID()}`, objectiveFile: true, objective: "", status: "active", tokensUsed: 0, turnsUsed: 0, createdAt: now, updatedAt: now }
        await ACTIONS["session.seedMetadata"]({ ...step, patch: { openchamber: { goal } } }, ctx)
      }
      const sent = await post("prompt", { text: step.prompt })
      if (step.wait === false) return
      const receipt = (await sent.json()).data?.id
      if (!receipt) fail("the server returned no prompt id")
      // The live status can still describe the previous turn when the
      // submission returns. Require an answer to this prompt before idle.
      while (true) {
        const history = await ctx.stand.request(`${session}/message`, { signal })
        if (!history.ok) fail(`reading the turn answered ${history.status}`)
        const messages = (await history.json()).data
        const index = messages.findIndex(message => message.id === receipt)
        // Core lists messages newest first. Older turns follow the receipt.
        if (index > 0 && messages.slice(0, index).some(message => message.type === "assistant") && await sessionStatus(ctx, id) === "idle") break
        await wait(250)
      }
      return
    }
    const args = ["send", "--session", sessionId(step, ctx), "--prompt", step.prompt, "--model", step.model ?? ctx.defaultModel, "--wait", "--timeout", String(step.timeout ?? 90)]
    if (step.goal) args.push("--goal")
    if (step.wait === false) ctx.background.push(ctx.stand.cliInBackground(args))
    else ctx.stand.cli(args, ((step.timeout ?? 90) + 30) * 1000)
  },
  async "session.idle"(step, ctx) {
    const id = sessionId(step, ctx)
    const deadline = Date.now() + timeoutOf(step)
    while (Date.now() < deadline) {
      if (await sessionStatus(ctx, id) === "idle") return
      await wait(250)
    }
    fail(`session ${step.session} is still ${await sessionStatus(ctx, id)}`)
  },
  async "session.busy"(step, ctx) {
    const id = sessionId(step, ctx)
    const deadline = Date.now() + timeoutOf(step)
    while (Date.now() < deadline) {
      if (await sessionStatus(ctx, id) === "busy") return
      await wait(150)
    }
    fail(`session ${step.session} never became busy`)
  },
  async "fixture.request"(step, ctx) {
    if (!step.prompt) fail("fixture.request needs a prompt")
    const query = new URLSearchParams({ session: sessionId(step, ctx), prompt: step.prompt })
    const deadline = Date.now() + timeoutOf(step)
    while (Date.now() < deadline) {
      const response = await fetch(`http://127.0.0.1:${ctx.stand.fixturePort}/__verify/active?${query}`, { signal: AbortSignal.timeout(2000) })
      if (!response.ok) fail(`the fixture request control answered ${response.status}; start a new verification stand`)
      const body = await response.json()
      if (body.active === true) return
      if (body.active !== false) fail("the fixture returned invalid request activity")
      await wait(100)
    }
    fail(`the fixture has no active request for session ${step.session} and prompt ${JSON.stringify(step.prompt)}`)
  },
  async "file.write"(step, ctx) {
    const content = Array.isArray(step.content) ? step.content.join("\n") : step.content
    for (let n = 1; n <= (step.times ?? 1); n += 1) {
      const file = projectPath(ctx, step.path.replaceAll("{n}", String(n).padStart(2, "0")))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, content)
    }
  },
  async "file.delete"(step, ctx) {
    rmSync(projectPath(ctx, step.path), { force: true })
  },
  async "repository.create"(step, ctx) {
    const directory = projectPath(ctx, step.path ?? "")
    const inside = relative(ctx.stand.project, directory)
    if (!inside || inside === ".." || inside.startsWith(`..${sep}`)) fail("repository.create needs a path inside the project")
    mkdirSync(directory, { recursive: true })
    gitIn(directory, ["init", "-q", "-b", "main"])
    for (const [file, content] of Object.entries(step.files ?? {})) {
      mkdirSync(dirname(join(directory, file)), { recursive: true })
      writeFileSync(join(directory, file), Array.isArray(content) ? content.join("\n") : content)
    }
    gitIn(directory, ["add", "-A"])
    gitIn(directory, ["commit", "-q", "--allow-empty", "-m", `Start ${step.path}`])
  },
  async "file.expect"(step, ctx) {
    const file = projectPath(ctx, step.path)
    const deadline = Date.now() + timeoutOf(step)
    let problem = null
    do {
      if (step.exists !== undefined) {
        problem = existsSync(file) === step.exists ? null : `${step.path} ${step.exists ? "does not exist" : "still exists"}`
        if (!problem) return
        await wait(200)
        continue
      }
      const actual = existsSync(file) && statSync(file).isFile() ? readFileSync(file, "utf8") : null
      problem = actual === null ? `${step.path} does not exist${ctx.page.fileChooserError ? `; the file picker failed: ${ctx.page.fileChooserError}` : ""}` : expectText(actual, step, step.path)
      if (!problem) return
      await wait(200)
    } while (Date.now() < deadline)
    fail(problem)
  },
  async settings(step, ctx) {
    if (step.expect !== undefined) {
      if (step.values !== undefined) fail("settings needs values or expect, not both")
      const expected = Object.entries(step.expect)
      if (!expected.length) fail("settings expect needs at least one field")
      const deadline = Date.now() + timeoutOf(step)
      let problem
      do {
        const response = await (ctx.stand.request ?? fetch)(`${ctx.stand.apiUrl}/api/config/settings`, { signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) })
        if (!response.ok) fail(`reading settings answered ${response.status}`)
        const actual = await response.json()
        problem = expected.filter(([key, value]) => JSON.stringify(actual?.[key]) !== JSON.stringify(value))
          .map(([key, value]) => `${key} is ${JSON.stringify(actual?.[key])}, expected ${JSON.stringify(value)}`).join("; ")
        if (!problem) return
        await wait(150)
      } while (Date.now() < deadline)
      fail(problem)
    }
    const values = step.values ?? {}
    const unknown = Object.keys(values).filter((key) => !PROFILE_KEYS.includes(key))
    if (unknown.length) fail(`settings ${unknown.join(", ")} are not profile settings, so the reset could not undo them`)
    const response = await (ctx.stand.request ?? fetch)(`${ctx.stand.apiUrl}/api/config/settings`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(values),
    })
    if (!response.ok) fail(`saving settings answered ${response.status}`)
    // The page did not make this request, so its recorder cannot see it.
    ctx.requests?.add("PUT@step /api/config/settings")
  },
  async "server.stop"(step, ctx) {
    await ctx.stand.stopApi()
  },
  async "server.start"(step, ctx) {
    await ctx.stand.startApi()
  },
  async "network.block"(step, ctx) {
    await ctx.page.client.send("Network.enable")
    await ctx.page.client.send("Network.setBlockedURLs", { urls: step.urls.map((url) => fill(url, step, ctx.vars)) })
  },
  async "network.allow"(step, ctx) {
    await ctx.page.client.send("Network.setBlockedURLs", { urls: [] })
  },
  async open(step, ctx) {
    const query = step.session ? `?session=${encodeURIComponent(sessionId(step, ctx))}` : ""
    if (step.phone) await ctx.page.usePhone(step.phone)
    await ctx.stand.signIn?.(ctx.page)
    await ctx.page.navigate(`${ctx.stand.uiUrl}/${ctx.page.phone ? "mobile.html" : ""}${query}`)
    await waitForReady(ctx, step.subsession)
    if (step.session && !ctx.page.phone && !step.subsession) {
      const selector = `[data-session-row="${sessionId(step, ctx)}"][aria-current="page"]`
      const shown = await ctx.page.poll(`!!document.querySelector(${JSON.stringify(selector)})`, READY_TIMEOUT_MS)
      if (!shown) fail(`session ${step.session} did not open`)
    }
  },
  async reload(step, ctx) {
    await ctx.page.reload()
    if (step.ready !== false) await waitForReady(ctx)
  },
  async click(step, ctx, allowCover) {
    const target = resolveTarget(step, ctx)
    if (allowCover) target.allowCover = allowCover
    const point = await ctx.page.click(target, timeoutOf(step), { button: ["right", "long"].includes(step.button) ? step.button : "left", count: step.clicks ?? 1, modifiers: step.mods ?? [], onCovered: step.dismissToasts ? (deadline) => ACTIONS["toast.dismiss"](step, ctx, deadline) : undefined })
    if (!point) fail(`nothing to click: ${describe(step)} is not visible`)
    if (!point.hits) fail(`nothing to click: ${describe(step)} stays covered by another element`)
  },
  async dragStart(step, ctx) {
    if (step.files) {
      ctx.drag = { data: { items: [], files: scratchFiles(step.files, ctx), dragOperationsMask: 1 }, native: false }
      return
    }
    const from = await ctx.page.point(resolveTarget(step, ctx), timeoutOf(step))
    if (!from) fail(`nothing to drag: ${describe(step)} is not visible`)
    const data = await ctx.page.startHtmlDrag(from)
    if (!data) {
      await ctx.page.endHtmlDrag(from)
      fail(`${describe(step)} did not start a drag`)
    }
    ctx.drag = { data, native: true }
  },
  async dragOver(step, ctx) {
    if (!ctx.drag) fail("dragOver needs a dragStart first")
    const point = await ctx.page.point({ ...resolveTarget(step, ctx), noScroll: true }, timeoutOf(step))
    if (!point?.hits) fail(`nothing to drag over: ${describe(step)} is not on screen`)
    await ctx.page.dragEvent("dragEnter", point, ctx.drag.data)
    await ctx.page.dragEvent("dragOver", point, ctx.drag.data)
  },
  async drop(step, ctx) {
    if (!ctx.drag) fail("drop needs a dragStart first")
    const point = await ctx.page.point({ ...resolveTarget(step, ctx), noScroll: true }, timeoutOf(step))
    if (!point?.hits) fail(`nothing to drop on: ${describe(step)} is not on screen`)
    const { data, native } = ctx.drag
    ctx.drag = null
    await ctx.page.dragEvent("dragEnter", point, data)
    await ctx.page.dragEvent("dragOver", point, data)
    await ctx.page.dragEvent("drop", point, data)
    if (native) await ctx.page.endHtmlDrag(point)
  },
  async dragCancel(step, ctx) {
    if (!ctx.drag?.native) fail("dragCancel needs a dragStart from a row first")
    const point = await ctx.page.point({ ...resolveTarget(step, ctx), noScroll: true }, timeoutOf(step))
    if (!point) fail(`nothing to end the drag on: ${describe(step)} is not on screen`)
    const { data } = ctx.drag
    ctx.drag = null
    await ctx.page.dragEvent("dragCancel", point, data)
    await ctx.page.endHtmlDrag(point)
  },
  async chooseFiles(step, ctx) {
    await ctx.page.armFileChooser(scratchFiles(step.files, ctx), step.capture)
  },
  async fileChooserDone(step, ctx) {
    const deadline = Date.now() + timeoutOf(step)
    while (!ctx.page.fileChooserSettled && Date.now() < deadline) await wait(150)
    if (!ctx.page.fileChooserSettled) fail("the file chooser did not finish")
    if (ctx.page.fileChooserError) fail(ctx.page.fileChooserError)
  },
  async download(step, ctx) {
    const deadline = Date.now() + timeoutOf(step)
    let found = null
    do {
      found = [...ctx.page.downloads.values()].find((download) => download.name === step.name) ?? null
      if (found?.state === "completed") break
      await wait(150)
    } while (Date.now() < deadline)
    if (found?.state !== "completed") fail(found ? `the download of ${step.name} is ${found.state}` : `no download named ${step.name}; got ${[...ctx.page.downloads.values()].map((download) => download.name).join(", ") || "none"}`)
    if (step.contains !== undefined) {
      const problem = expectText(readFileSync(join(ctx.downloadDir, step.name), "utf8"), step, `the downloaded ${step.name}`)
      if (problem) fail(problem)
    }
  },
  async hover(step, ctx) {
    const point = await ctx.page.hover(resolveTarget(step, ctx), timeoutOf(step), step.mods ?? [])
    if (!point) fail(`nothing to hover: ${describe(step)} is not visible`)
    if (!point.hits) fail(`nothing to hover: ${describe(step)} stays covered by another element`)
  },
  async drag(step, ctx) {
    if (!step.to?.on) fail("a drag needs \"to\" with its own \"on\"")
    const from = await ctx.page.point(resolveTarget(step, ctx), timeoutOf(step))
    if (!from) fail(`nothing to drag from: ${describe(step)} is not visible`)
    // Scrolling to the destination would move the origin already measured, so
    // both ends have to be on screen together.
    const to = await ctx.page.point({ ...resolveTarget(step.to, ctx), noScroll: true }, timeoutOf(step))
    if (!to?.hits) fail(`nothing to drag to: ${describe(step.to)} is not on screen with ${describe(step)}`)
    await ctx.page.drag(from, to)
  },
  async wheel(step, ctx) {
    const point = await ctx.page.point({ ...resolveTarget(step, ctx), noScroll: true }, timeoutOf(step))
    if (!point) fail(`nothing to scroll: ${describe(step)} is not visible`)
    for (let turn = 0; turn < (step.times ?? 1); turn += 1) {
      await ctx.page.mouse("mouseWheel", point, { deltaX: step.dx ?? 0, deltaY: step.dy ?? 0 })
      await wait(120)
    }
  },
  async type(step, ctx) {
    if (step.shell) {
      await ctx.page.insertText("!")
      const target = resolveTarget({ on: "composer.editorAs", placeholder: "Enter shell command..." }, ctx)
      const { ok } = await waitForState(ctx, target, (state) => state.shown > 0, timeoutOf(step))
      if (!ok) fail("the composer did not enter shell mode")
    }
    await ctx.page.insertText(step.command ? fixtureCommand(step.command, ctx.stand.project) : step.text)
  },
  async press(step, ctx) {
    for (let count = 0; count < (step.times ?? 1); count += 1) await ctx.page.press(step.key, step.mods ?? [])
  },
  async see(step, ctx) {
    const target = resolveTarget(step, ctx)
    const { ok, state } = await waitForState(ctx, target, SEE_CHECK(step), timeoutOf(step))
    if (!ok) fail(`expected ${describe(step)}${step.count !== undefined ? ` ×${step.count}` : ""}${step.disabled !== undefined ? (step.disabled ? " disabled" : " enabled") : ""}; found ${stateLine(state)}`)
  },
  async above(step, ctx) {
    if (!step.to?.on) fail("\"above\" needs \"to\" with its own \"on\"")
    const upper = resolveTarget(step, ctx)
    const lower = resolveTarget(step.to, ctx)
    const name = (part) => `${describe(part)}${part.session ? ` of ${ctx.vars[part.session] ?? part.session}` : ""}${part.scope ? ` in ${part.scope}` : ""}${part.index ? ` #${part.index}` : ""}`
    const deadline = Date.now() + timeoutOf(step)
    let tops = null
    while (true) {
      tops = await ctx.page.evaluate(`(() => {
        const top = (shown, index) => shown[index] ? shown[index].getBoundingClientRect().top : null
        return { upper: top(${ctx.page.query(upper)}, ${upper.index}), lower: top(${ctx.page.query(lower)}, ${lower.index}) }
      })()`)
      if (tops.upper !== null && tops.lower !== null && tops.upper < tops.lower) return
      const left = deadline - Date.now()
      if (left <= 0) break
      await wait(Math.min(150, left))
    }
    const what = `expected ${name(step)} above ${name(step.to)}`
    if (tops.upper === null) fail(`${what}; the first is not rendered`)
    if (tops.lower === null) fail(`${what}; the second is not rendered`)
    fail(`${what}; it is at ${Math.round(tops.upper)} px, the other at ${Math.round(tops.lower)} px`)
  },
  async gone(step, ctx) {
    const target = resolveTarget(step, ctx)
    const { ok, state } = await waitForState(ctx, target, (current) => (step.detached ? current.all : current.shown) === 0, timeoutOf(step))
    if (!ok) fail(`expected ${describe(step)} to ${step.detached ? "leave the page" : "disappear"}; still ${step.detached ? `${state.all} in the page` : stateLine(state)}`)
  },
  async steady(step, ctx) {
    const target = resolveTarget(step, ctx)
    const deadline = Date.now() + (step.ms ?? 1500)
    while (Date.now() < deadline) {
      const state = await visibleState(ctx, target)
      if (state.shown !== step.count) fail(`expected ${describe(step)} to stay at ${step.count}; became ${stateLine(state)}`)
      await wait(150)
    }
  },
  async editor(step, ctx) {
    if (step.caret !== undefined && !["start", "end"].includes(step.caret)) fail("editor caret needs start or end")
    const selector = "[data-chat-input] .cm-content"
    const deadline = Date.now() + timeoutOf(step)
    let problem = null
    do {
      const actual = await ctx.page.evaluate(`${EDITOR_TEXT}(document.querySelector(${JSON.stringify(selector)}))`)
      problem = actual === null ? `no editor at ${selector}` : step.empty ? (actual === "" ? null : `the editor holds ${JSON.stringify(actual)}`) : expectText(actual, step, "the editor")
      if (!problem && step.caret) {
        const atEdge = await ctx.page.evaluate(`(() => {
          const editor = document.querySelector(${JSON.stringify(selector)})
          const selection = getSelection()
          if (!editor || document.activeElement !== editor || !selection?.isCollapsed || !editor.contains(selection.anchorNode)) return false
          const range = document.createRange()
          range.selectNodeContents(editor)
          range[${JSON.stringify(step.caret === "start" ? "setEnd" : "setStart")}](selection.anchorNode, selection.anchorOffset)
          const content = range.cloneContents()
          for (const placeholder of content.querySelectorAll(".cm-placeholder")) placeholder.remove()
          return content.textContent.length === 0
        })()`)
        if (!atEdge) problem = `the editor caret is not at the ${step.caret}`
      }
      if (!problem) return
      await wait(150)
    } while (Date.now() < deadline)
    fail(problem)
  },
  async keyboard(step, ctx) {
    if (!step.visible) fail("keyboard needs the visible height it leaves")
    await ctx.page.evaluate(`(() => {
      for (const [name, value] of Object.entries(${JSON.stringify({ height: step.visible, offsetTop: step.offsetTop ?? 0 })})) {
        Object.defineProperty(visualViewport, name, { configurable: true, value })
      }
      visualViewport.dispatchEvent(new Event("resize"))
    })()`)
  },
  async aboveKeyboard(step, ctx) {
    const target = resolveTarget(step, ctx)
    const deadline = Date.now() + timeoutOf(step)
    let state = null
    do {
      state = await ctx.page.evaluate(`(() => {
        const element = ${ctx.page.query({ ...target, all: true, inView: false })}[${target.index}]
        if (!element) return null
        const { top, bottom } = element.getBoundingClientRect()
        const area = { top: visualViewport.offsetTop, bottom: visualViewport.offsetTop + visualViewport.height }
        for (let node = element; node && getComputedStyle(node).position !== "fixed"; node = node.parentElement) {
          const parent = node.parentElement
          if (!parent || getComputedStyle(parent).overflowY === "visible") continue
          const clip = parent.getBoundingClientRect()
          area.top = Math.max(area.top, clip.top)
          area.bottom = Math.min(area.bottom, clip.bottom)
        }
        return { top, bottom, area, fits: bottom > top && top >= area.top - 1 && bottom <= area.bottom + 1 }
      })()`)
      if (state?.fits) return
      await wait(150)
    } while (Date.now() < deadline)
    fail(state
      ? `${describe(step)} is at ${Math.round(state.top)}-${Math.round(state.bottom)} px, outside the visible ${Math.round(state.area.top)}-${Math.round(state.area.bottom)} px`
      : `${describe(step)} is not in the page`)
  },
  async field(step, ctx) {
    const target = resolveTarget(step, ctx)
    const deadline = Date.now() + timeoutOf(step)
    let problem = null
    do {
      const actual = await ctx.page.evaluate(`(${ctx.page.query(target)}[${target.index}] ?? null)?.value ?? null`)
      problem = actual === null ? `no field at ${describe(step)}` : expectText(actual, step, describe(step))
      if (!problem) return
      await wait(150)
    } while (Date.now() < deadline)
    fail(problem)
  },
  async url(step, ctx) {
    const deadline = Date.now() + timeoutOf(step)
    let actual = ""
    do {
      actual = await ctx.page.evaluate("location.href")
      if (actual.includes(fill(step.contains, step, ctx.vars))) return
      await wait(150)
    } while (Date.now() < deadline)
    fail(`the URL is ${actual}, expected it to contain ${step.contains}`)
  },
  async remember(step, ctx) {
    const target = resolveTarget(step, ctx)
    const property = step.property ?? step.attr
    const read = step.property
      ? `getComputedStyle(element).getPropertyValue(${JSON.stringify(property)}).trim()`
      : `element.getAttribute(${JSON.stringify(property)})`
    const value = await ctx.page.evaluate(`(() => {
      const element = ${ctx.page.query(target)}[${target.index}]
      return element ? ${read} : null
    })()`)
    if (value === null || (step.property && !value)) fail(`${describe(step)} has no ${property}`)
    ctx.vars[step.as] = value
  },
  async clipboard(step, ctx) {
    if (step.set !== undefined) {
      await ctx.page.evaluate(`navigator.clipboard.writeText(${JSON.stringify(step.set)})`)
      return
    }
    // `{var}` placeholders name remembered values, as in `url`.
    const expected = {
      equals: step.equals === undefined ? undefined : fill(step.equals, step, ctx.vars),
      contains: step.contains === undefined ? undefined : fill(step.contains, step, ctx.vars),
      containsLines: step.containsLines?.map((line) => fill(line, step, ctx.vars)),
    }
    const deadline = Date.now() + timeoutOf(step)
    let actual = ""
    do {
      actual = await ctx.page.evaluate("navigator.clipboard.readText().catch((error) => 'clipboard error: ' + error.message)")
      if (!expectText(actual, expected, "the clipboard")) return
      await wait(150)
    } while (Date.now() < deadline)
    fail(expectText(actual, expected, "the clipboard"))
  },
  async screenshot(step, ctx) {
    await ctx.page.screenshot(join(ctx.dir, `${String(++ctx.shots).padStart(2, "0")}-${step.name}.png`))
    ctx.artifacts.push(`${String(ctx.shots).padStart(2, "0")}-${step.name}.png`)
  },
  async inspect(step, ctx) {
    const found = await ctx.page.evaluate(`${DEEP_QUERY}(${JSON.stringify(step.selector)}).slice(0, ${step.limit ?? 30}).map((element) => ({
      tag: element.tagName.toLowerCase(),
      attributes: Object.fromEntries([...element.attributes].filter((attribute) => attribute.name !== "class" && attribute.name !== "style").map((attribute) => [attribute.name, attribute.value.slice(0, 120)])),
      visible: element.checkVisibility(),
      shadow: Boolean(element.shadowRoot),
      text: (element.innerText ?? "").trim().replace(/\\s+/g, " ").slice(0, ${step.full ? 100000 : 160}),
      props: Object.fromEntries(${JSON.stringify(step.props ?? [])}.map((name) => [name, element[name]])),
    }))`)
    const name = `inspect-${++ctx.shots}.json`
    writeFileSync(join(ctx.dir, name), JSON.stringify({ selector: step.selector, found }, null, 2))
    ctx.artifacts.push(name)
  },
  async style(step, ctx) {
    if (!step.property || step.equals === undefined) fail("style needs a CSS property and an equals value")
    const target = resolveTarget(step, ctx)
    const expected = fill(step.equals, step, ctx.vars)
    const deadline = Date.now() + timeoutOf(step)
    let actual = null
    do {
      actual = await ctx.page.evaluate(`(() => {
        const element = ${ctx.page.query(target)}[${target.index}]
        return element ? getComputedStyle(element).getPropertyValue(${JSON.stringify(step.property)}).trim() : null
      })()`)
      if (actual === expected) return
      if (Date.now() >= deadline) break
      await wait(150)
    } while (Date.now() < deadline)
    fail(`${describe(step)} ${step.property} is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
  },
  async pause(step) {
    await wait(step.ms)
  },
  async "click.at"(step, ctx) {
    if (!step.to?.on) fail("click.at needs \"to\" with the allowed cover's \"on\"")
    await ACTIONS.click(step, ctx, resolveTarget(step.to, ctx).selector)
  },
}

export const ACTION_NAMES = Object.keys(ACTIONS)

export const runStep = async (step, ctx) => {
  if (step.do === "clipboard" && step.command) step = { ...step, set: fixtureCommand(step.command, ctx.stand.project) }
  if (step.shortcut) {
    // The installed Linux UI has no Vite /@fs endpoint.
    const shortcut = ctx.stand.bloodRoot && step.shortcut === "save_file" ? "Ctrl + S" : await ctx.page.evaluate(`(async () => {
      const { formatShortcutForDisplay, getEffectiveShortcutCombo } = await import(${JSON.stringify(SHORTCUT_MODULE_URL)})
      return formatShortcutForDisplay(getEffectiveShortcutCombo(${JSON.stringify(step.shortcut)}, {}))
    })()`)
    step = { ...step, label: step.label.replace("{shortcut}", shortcut) }
  }
  const action = ACTIONS[step.do]
  if (!action) fail(`unknown step "${step.do}"`)
  await action(step, ctx)
}
