import { wait } from '../../scripts/perf/cdp.mjs'

// These functions run in the scene's document over CDP.
function status() {
  const overlay = document.querySelector('vite-error-overlay')
  if (overlay) return { error: overlay.shadowRoot?.querySelector('.message')?.textContent || 'Vite compilation failed' }
  return window.lab
}

function locate(step) {
  if (step.text) return document.body.innerText.includes(step.text)
  const nodes = document.querySelectorAll(step.click || step.expect)
  if (step.click && nodes.length > 1) throw Error(`Ambiguous click: ${step.click}`)
  const node = nodes[0]
  if (!node?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
  if (step.click) node.scrollIntoView({ block: 'nearest' })
  const box = node.getBoundingClientRect()
  if (!box.width || !box.height || box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) return false
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  if (step.click && (!node.contains(document.elementFromPoint(x, y)) || node.matches(':disabled'))) return false
  return { x, y }
}

async function settle() {
  const deadline = performance.now() + 5000
  // Vite's afterUpdate precedes React Refresh's debounced commit by 16 ms.
  // Five frames can pass faster than that on high refresh rate displays.
  const earliest = performance.now() + 32
  let stable = 0
  const changes = new MutationObserver(() => { stable = 0 })
  changes.observe(document.body, { attributes: true, childList: true, subtree: true, characterData: true })
  try {
    while (stable < 5 || performance.now() < earliest) {
      await new Promise(requestAnimationFrame)
      if (performance.now() > deadline) throw Error('Scene did not settle')
      const moving = document.getAnimations().some(a => a.playState === 'running' && a.effect.getTiming().iterations !== Infinity)
      if (window.lab.updating || moving || document.fonts.status !== 'loaded') stable = 0
      else stable++
    }
  } finally {
    changes.disconnect()
  }
  const controls = [...document.querySelectorAll('button,input,textarea,select,[role=switch],[aria-expanded],[aria-selected]')]
  const active = document.activeElement
  return {
    ...window.lab,
    visibleText: document.body.innerText,
    focus: active.tagName,
    controls: controls.map(node => ({
      tag: node.tagName, label: node.ariaLabel || node.innerText, focused: node === active,
      value: node.value, checked: node.ariaChecked ?? node.checked, disabled: node.disabled,
      expanded: node.ariaExpanded, selected: node.ariaSelected, pressed: node.ariaPressed,
      box: node.getBoundingClientRect().toJSON(),
    })),
  }
}

async function pixelDiff(before, after) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  async function decode(data) {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    if (canvas.width !== image.width || canvas.height !== image.height) {
      canvas.width = image.width
      canvas.height = image.height
    }
    ctx.drawImage(image, 0, 0)
    return ctx.getImageData(0, 0, canvas.width, canvas.height)
  }
  const a = await decode(before)
  const b = await decode(after)
  if (a.width !== b.width || a.height !== b.height) throw Error('Viewport changed. Start a new baseline.')
  const first = new Uint32Array(a.data.buffer)
  const last = new Uint32Array(b.data.buffer)
  let pixels = 0
  for (let i = 0; i < first.length; i++) {
    if (first[i] === last[i]) last[i] = 0
    else {
      pixels++
      b.data.set([255, 0, 80, 255], i * 4)
    }
  }
  ctx.putImageData(b, 0, 0)
  return { pixels, total: first.length, png: canvas.toDataURL().split(',')[1] }
}

export function pageDriver(client, url, key) {
  const errors = []
  const send = (method, params) => client.send(method, params, { timeoutMs: 12_000 })
  client.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) => errors.push(e.exception?.description || e.text))
  client.on('Runtime.consoleAPICalled', event => {
    if (event.type === 'error') errors.push(event.args.map(arg => arg.description ?? arg.value).join(' '))
  })
  client.on('Network.responseReceived', ({ response }) => {
    if (response.status >= 400) errors.push(`HTTP ${response.status}: ${new URL(response.url).pathname}`)
  })
  async function evaluate(fn, ...args) {
    const expression = `(${fn})(...${JSON.stringify(args)})`
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text)
    return result.value
  }
  async function until(label, check) {
    const deadline = Date.now() + 12_000
    do {
      const info = await evaluate(status)
      if (info?.error) throw Error(info.error)
      if (errors.length) throw Error(errors[0])
      if (info && !info.updating) {
        const result = await check(info)
        if (result) return result
      }
      await wait(25)
    } while (Date.now() < deadline)
    throw Error(`Timed out waiting for ${label}`)
  }
  async function act(step) {
    if (step.type) return send('Input.insertText', { text: step.type })
    if (step.key) {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: step.key, code: step.key })
      return
    }
    const point = await until(JSON.stringify(step), () => evaluate(locate, step))
    if (step.click) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 })
      }
    }
  }
  return {
    errors,
    async connect() {
      await Promise.all([send('Page.enable'), send('Network.enable'), send('Runtime.enable')])
      await send('Network.setExtraHTTPHeaders', { headers: { 'x-react-lab': key } })
      await send('Page.bringToFront')
    },
    async navigate() {
      const loaded = client.once('Page.loadEventFired', 15_000)
      await Promise.all([loaded, send('Page.navigate', { url })])
    },
    async prepare(command, previous) {
      const info = await until('a new HMR update or reload', current =>
        command !== 'after' || previous.documentId !== current.documentId || previous.revision !== current.revision ? current : null)
      const reload = previous && info.documentId !== previous.documentId
      if (!previous || reload) {
        const [width, height] = info.viewport
        if (![width, height].every(x => Number.isInteger(x) && x > 0 && x <= 4096)) throw Error('Invalid viewport')
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: info.theme }] })
        for (const step of info.steps) await act(step)
      }
      const state = await evaluate(settle)
      if (state.documentId !== info.documentId || state.revision !== info.revision) throw Error('Scene changed during capture. Retry.')
      if (!await evaluate(locate, { expect: '#root > *' })) throw Error('No visible scene root')
      return { ...state, mode: !previous ? 'initial' : reload ? 'reload+replay' : previous.revision !== state.revision ? 'hmr' : 'same-document' }
    },
    async verifyFrame(command, state) {
      // Intermediate assertions can describe a state that later clicks undo.
      // Check the final ones against the settled frame, never the old DOM.
      if (command !== 'snap') {
        const lastAction = state.steps.findLastIndex(step => !step.expect && !step.text)
        for (const step of state.steps.slice(lastAction + 1)) {
          if (!await evaluate(locate, step)) throw Error(`Frame assertion failed: ${JSON.stringify(step)}`)
        }
      }
      const current = await evaluate(status)
      if (current?.error) throw Error(current.error)
      if (current?.updating || current?.documentId !== state.documentId || current.revision !== state.revision) {
        throw Error('Scene changed during capture. Retry.')
      }
    },
    screenshot: async () => (await send('Page.captureScreenshot', { format: 'png' })).data,
    diff: (a, b) => evaluate(pixelDiff, a, b),
  }
}
