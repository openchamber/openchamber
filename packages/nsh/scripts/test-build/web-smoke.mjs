import { writeFileSync } from "node:fs"

import { Page } from "../../../../scripts/design/shots.mjs"
import { launchChrome, reservePort, resolveChrome, resolveProfileDir, wait } from "../../../../scripts/perf/cdp.mjs"

const [address, project, sessionTitle, changedFile, fileName, fileText] = process.argv.slice(2)
if (!address || !project || !sessionTitle || !changedFile || !fileName || !fileText) {
  throw new Error("Usage: node web-smoke.mjs <url> <fixture project> <session title> <changed file> <file name> <file text>")
}

const url = new URL(address)
const port = await reservePort()
const executable = resolveChrome(process.env.CHROME_BINARY)
const profile = resolveProfileDir(undefined, "nsh-web-smoke")
const chrome = launchChrome({ chrome: executable, profileDir: profile.dir, port, headless: true })
profile.removeAfter(chrome)
const errors = []
let page
let stage = "startup"

const readOfDeletedDraftFolder = /^Failed to fetch git status: GitRepositoryUnreadableError: fatal: cannot change to '[^']*\/chats\/\d{4}-\d\d-\d\d\/session-[0-9a-f-]{36}': No such file or directory(?:\n|$)/

// NSH can render controls in shadow roots; test the visible DOM, not internal player state.
function visibleMatch(kind, values) {
  function search(root) {
    for (const element of root.querySelectorAll("*")) {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      if (rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none") {
        const text = (element.value ?? element.textContent ?? "").trim()
        const ownText = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent).join("").trim()
        const label = element.getAttribute("aria-label") ?? element.getAttribute("title") ?? ""
        const id = element.getAttribute("data-testid") ?? element.id
        const match = values.some((value) => {
          if (kind === "id") return id === value
          if (kind === "exact-label") return element.getAttribute("aria-label") === value
          if (kind === "label") return label === value || label.startsWith(`${value},`)
          if (kind === "contains") return ownText.includes(value) || (element.children.length === 0 && text.includes(value))
          return ownText === value || (element.children.length === 0 && text === value)
        })
        if (match) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      }
      const nested = element.shadowRoot && search(element.shadowRoot)
      if (nested) return nested
    }
    return null
  }
  return search(document)
}

const match = (kind, ...values) => page.evaluate(`(${visibleMatch})(${JSON.stringify(kind)}, ${JSON.stringify(values)})`)
const assertHealthy = async () => {
  if (errors.length) throw new Error(`${stage}: ${errors.join("\n")}`)
  if (await match("text", "Something went wrong", "The on-demand page did not start")) {
    throw new Error(`${stage}: an error boundary or player error is visible`)
  }
}

const waitFor = async (kind, ...values) => {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    await assertHealthy()
    const point = await match(kind, ...values)
    if (point) return point
    await wait(100)
  }
  throw new Error(`${stage}: missing visible ${kind}: ${values.join(" / ")}`)
}

const click = async (kind, ...values) => {
  const point = await waitFor(kind, ...values)
  await page.mouse("mouseMoved", point)
  await page.mouse("mousePressed", point, { button: "left", buttons: 1, clickCount: 1 })
  await page.mouse("mouseReleased", point, { button: "left", buttons: 0, clickCount: 1 })
}

const screenshot = async () => {
  if (!process.env.SMOKE_SCREENSHOT) return
  const { data } = await page.client.send("Page.captureScreenshot", { format: "png" })
  writeFileSync(process.env.SMOKE_SCREENSHOT, Buffer.from(data, "base64"))
}

const passed = async () => {
  await assertHealthy()
  console.log(`PASS ${stage}`)
}

const openAndCloseSettings = async () => {
  stage = "open Settings"
  await click("label", "Settings")
  await waitFor("label", "Search settings")
  stage = "close Settings"
  await click("exact-label", "Close settings")
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    await assertHealthy()
    if (!await match("label", "Search settings") && !await match("exact-label", "Close settings")) {
      await passed()
      return
    }
    await wait(100)
  }
  throw new Error(`${stage}: Settings remained visible after clicking Close settings`)
}

try {
  page = await Page.open(port)
  await page.setViewport({ width: 1454, height: 841, deviceScaleFactor: 1 })
  page.client.on("Runtime.exceptionThrown", ({ exceptionDetails }) => {
    errors.push(exceptionDetails?.exception?.description ?? exceptionDetails?.text ?? "uncaught browser exception")
  })
  page.client.on("Runtime.consoleAPICalled", ({ type, args }) => {
    if (type === "error" || type === "assert") {
      const message = args.map((arg) => arg.value ?? arg.description ?? arg.type).join(" ")
      if (readOfDeletedDraftFolder.test(message)) console.log(`IGNORED in ${stage}: ${message.split("\n")[0]}`)
      else errors.push(message)
    }
  })
  await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    if (location.origin !== ${JSON.stringify(url.origin)}) return;
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, address, async) {
      if (async !== undefined && !async) {
        const path = new URL(address, location.href).pathname;
        const message = "Synchronous XHR on the NSH renderer: " + method + " " + path;
        console.error(message);
        throw new Error(message);
      }
      return Reflect.apply(open, this, arguments);
    };
    if (window !== window.top) return;
    for (const id of ["dev.openchamber.nsh.testbuild", "openchamber.nsh.testbuild"]) {
      localStorage.setItem("nsh:" + id + ":openchamber.nsh.testbuild.connection",
        JSON.stringify({ server: location.origin, project: ${JSON.stringify(project)}, token: "" }));
    }
  })()` })
  await page.navigate(url.href)

  stage = "chat"
  await click("exact-label", sessionTitle)
  await waitFor("id", "transcript")
  await waitFor("id", "chat-input")
  await passed()
  await screenshot()

  stage = "draft"
  await click("id", "shell-titlebar-new-session")
  await waitFor("id", "draft", "composer-form-draft-title")
  await waitFor("id", "chat-input")
  await passed()

  await openAndCloseSettings()
  stage = "return to transcript from draft"
  await click("exact-label", sessionTitle)
  await waitFor("id", "transcript")
  await passed()

  await openAndCloseSettings()
  stage = "restore the open transcript after Settings"
  await waitFor("id", "transcript")
  await passed()

  stage = "Git panel"
  await click("label", "Git")
  await waitFor("contains", changedFile)
  await passed()

  stage = "file"
  await click("label", "Files")
  await click("text", fileName)
  await waitFor("contains", fileText)
  await passed()
  // Catch exceptions queued by the final view after the content first appears.
  await wait(400)
  await assertHealthy()
  console.log("VERDICT PASS")
} catch (error) {
  if (page) await screenshot().catch(() => {})
  throw error
} finally {
  page?.client.close()
  chrome.kill()
}
