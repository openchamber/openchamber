// Injected into every page before the app's own scripts run. Works through shadow roots, so one
// vocabulary finds the same control, and the same movement, on the React page and on the NSH page.
(() => {
  if (window.__kit) return
  // The hot-reload dev page shows its connection state in a pill of its own; the packaged page has none.
  addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style")
    style.textContent = "#status { display: none !important }"
    document.head.append(style)
  })
  const round = (value) => Math.round(value * 100) / 100
  const box = (element) => {
    const rect = element.getBoundingClientRect()
    return { x: round(rect.left), y: round(rect.top), w: round(rect.width), h: round(rect.height) }
  }
  const shown = (element) => {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return false
    for (let node = element; node; node = node.parentElement ?? (node.getRootNode() instanceof ShadowRoot ? node.getRootNode().host : null)) {
      const style = getComputedStyle(node)
      if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") return false
    }
    return true
  }
  const onScreen = (element) => {
    const rect = element.getBoundingClientRect()
    return rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth
  }
  const deep = () => {
    const out = []
    const walk = (node) => {
      for (const element of node.querySelectorAll("*")) {
        out.push(element)
        if (element.shadowRoot) walk(element.shadowRoot)
      }
    }
    walk(document)
    return out
  }
  const ownText = (element) => [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join("").trim()
  // NSH keeps the words of its interface in a script of the page from the first moment, so a wait for one of them ended on an empty window.
  const UNREAD = ["SCRIPT", "STYLE", "NOSCRIPT"]
  const labelOf = (element) => element.getAttribute("aria-label") ?? element.getAttribute("title") ?? ""
  const idOf = (element) => element.getAttribute("data-testid") ?? element.id ?? ""
  const matches = (element, spec) => {
    if (spec.sel && !element.matches(spec.sel)) return false
    if (spec.id && idOf(element) !== spec.id) return false
    if (spec.label && labelOf(element) !== spec.label) return false
    if (spec.labelPrefix && !labelOf(element).startsWith(spec.labelPrefix)) return false
    if (spec.text || spec.contains) {
      const whole = String(element.value ?? element.textContent ?? "").trim()
      const own = ownText(element)
      const leaf = element.children.length === 0
      if (spec.text && !(own === spec.text || (leaf && whole === spec.text))) return false
      if (spec.contains && !(own.includes(spec.contains) || (leaf && whole.includes(spec.contains)))) return false
    }
    if (spec.role && element.getAttribute("role") !== spec.role) return false
    if (spec.tag && element.tagName.toLowerCase() !== spec.tag) return false
    if (spec.under) {
      const roots = window.__kit.find(spec.under)
      if (!roots.some((root) => root === element || root.contains(element) || root.shadowRoot?.contains(element))) return false
    }
    if (spec.nth !== undefined) return true
    return true
  }
  const CONTROL = 'button, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="combobox"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="slider"], [role="textbox"], [role="link"], input, textarea, select, a[href]'
  const describe = (element) => {
    const style = getComputedStyle(element)
    const rect = box(element)
    return {
      tag: element.tagName.toLowerCase(),
      id: idOf(element) || undefined,
      label: labelOf(element) || undefined,
      role: element.getAttribute("role") ?? undefined,
      text: ownText(element).slice(0, 80) || undefined,
      placeholder: element.getAttribute("placeholder") ?? undefined,
      disabled: element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true" || undefined,
      pressed: element.getAttribute("aria-pressed") ?? undefined,
      expanded: element.getAttribute("aria-expanded") ?? undefined,
      selected: element.getAttribute("aria-selected") ?? undefined,
      checked: element.getAttribute("aria-checked") ?? undefined,
      haspopup: element.getAttribute("aria-haspopup") ?? undefined,
      box: rect,
      radius: style.borderRadius,
      bg: stored(style.backgroundColor),
      color: stored(style.color),
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      padding: style.padding,
      gap: style.gap,
      border: style.borderTopWidth === "0px" ? undefined : `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
      opacity: style.opacity,
    }
  }
  // A computed color as the canvas stores it, so oklab() and color-mix() compare with plain rgb().
  let canvas
  const colors = new Map()
  const stored = (value) => {
    let known = colors.get(value)
    if (known === undefined) colors.set(value, known = asStored(value))
    return known
  }
  const asStored = (value) => {
    if (!/oklab|oklch|color\(|lab\(|lch\(/.test(value)) return value
    try {
      canvas ??= document.createElement("canvas")
      const context = canvas.getContext("2d", { willReadFrequently: true })
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = value
      context.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
      return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 100) / 100})`
    } catch {
      return value
    }
  }
  const parentOf = (node) => node.parentElement ?? (node.getRootNode() instanceof ShadowRoot ? node.getRootNode().host : null)
  // One entry per line of text, named by how it begins: the apps split a line into elements differently.
  let area
  const seen = (root, contents) => {
    const parts = [], styles = new Map(), about = new Map(), range = document.createRange()
    const styleOf = (node) => { let style = styles.get(node); if (!style) styles.set(node, style = getComputedStyle(node)); return style }
    // Opacity, clip, background, turn and scale a node gets from everything around it.
    const around = (node) => {
      if (!node) return { opacity: 1, top: 0, bottom: innerHeight, left: 0, right: innerWidth, background: "", turn: 0, scale: 1 }
      const known = about.get(node)
      if (known) return known
      const style = styleOf(node), outer = around(parentOf(node))
      // The chat's own scroller cuts whatever passes its edge; that is scrolling, not a row opening.
      const hides = style.overflowY !== "visible" || style.overflowX !== "visible", rect = hides ? node.getBoundingClientRect() : null
      const clips = hides && rect.height < innerHeight * 0.6
      // A side panel is as tall as the window and opens by its width, so sideways every edge counts.
      const across = style.overflowX !== "visible"
      const own = {
        opacity: style.visibility === "hidden" ? 0 : outer.opacity * Number(style.opacity),
        top: clips ? Math.max(outer.top, rect.top) : outer.top, bottom: clips ? Math.min(outer.bottom, rect.bottom) : outer.bottom,
        left: across ? Math.max(outer.left, rect.left) : outer.left, right: across ? Math.min(outer.right, rect.right) : outer.right,
        background: /, 0\)$|^transparent$/.test(style.backgroundColor) ? outer.background : style.backgroundColor,
        turn: outer.turn, scale: outer.scale,
      }
      if (style.rotate !== "none") own.turn += Math.round(parseFloat(style.rotate))
      if (style.scale !== "none") own.scale *= Math.abs(parseFloat(style.scale))
      if (style.transform !== "none") { const matrix = new DOMMatrix(style.transform); own.turn += Math.round(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI); own.scale *= Math.hypot(matrix.a, matrix.b) }
      about.set(node, own)
      return own
    }
    const add = (text, node, rect, tint) => {
      if (rect.bottom < 0 || rect.top > innerHeight || !rect.width) return
      const { opacity, background, turn, scale, top, bottom, left, right } = around(node)
      const from = Math.max(rect.top, top), height = Math.min(rect.bottom, bottom) - from
      const width = Math.min(rect.right, right) - Math.max(rect.left, left)
      if (height <= 0.5 || width <= 0 || opacity < 0.01) return
      parts.push({ text, x: rect.left, right: rect.right, y: rect.top, middle: rect.top + Math.min(rect.height, 24) / 2, height, width, opacity, turn, scale, color: tint ?? styleOf(node).color, background: tint ? around(parentOf(node)).background : background })
    }
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.nodeValue.replace(/[\s\u2022\u00b7\u2026]+/g, "")
          if (!text) continue
          range.selectNodeContents(child)
          add(text, node, range.getClientRects()[0] ?? range.getBoundingClientRect())
        } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== "STYLE" && child.tagName !== "SCRIPT") {
          const rect = child.getBoundingClientRect()
          if (rect.width > 3 && rect.width <= 28 && rect.height <= 28 && (child.matches("svg, img") || styleOf(child).maskImage !== "none" || styleOf(child).backgroundImage !== "none")) { add("", child, rect, styleOf(child).maskImage !== "none" ? styleOf(child).backgroundColor : undefined); continue }
          if (child.shadowRoot) walk(child.shadowRoot)
          walk(child)
        }
      }
    }
    // Looking through the whole page in every frame would slow the page down and change the movement being recorded.
    if (!area?.isConnected || !shown(area)) area = window.__kit.find(root)[0]
    const top = area
    if (top && contents) { if (top.shadowRoot) walk(top.shadowRoot); walk(top) }
    parts.sort((a, b) => a.middle - b.middle)
    const lines = []
    for (const part of parts) {
      const line = lines.findLast((item) => Math.abs(item.middle - part.middle) <= 5)
      if (line) line.parts.push(part); else lines.push({ middle: part.middle, parts: [part] })
    }
    const out = {}, used = new Map()
    const put = (name, part) => {
      const count = (used.get(name) ?? 0) + 1
      used.set(name, count)
      out[count > 1 ? `${name} (${count})` : name] = { x: Math.round(part.x), y: Math.round(part.y), width: Math.round(part.width), height: Math.round(part.height), scale: round(part.scale), opacity: round(part.opacity), turn: part.turn, color: stored(part.color), background: stored(part.background) }
    }
    // The root itself, as far as it shows: a panel often keeps its width while the box around it uncovers it.
    if (top) {
      const rect = top.getBoundingClientRect(), clip = around(top)
      const x = Math.max(rect.left, clip.left), y = Math.max(rect.top, clip.top)
      const width = Math.min(rect.right, clip.right) - x, height = Math.min(rect.bottom, clip.bottom) - y
      if (width > 0.5 && height > 0.5 && clip.opacity >= 0.01) put("the area itself", { ...clip, x, y, width, height, color: styleOf(top).color })
    }
    for (const line of lines) {
      line.parts.sort((a, b) => a.x - b.x)
      const words = line.parts.filter((part) => part.text), name = words.map((part) => part.text).join("").slice(0, 22)
      if (name) put(`line "${name}"`, words[0])
      for (const part of line.parts) if (!part.text) put(`icon in "${name}"`, part)
      // What a pointer lights up is often the end of a line, such as its buttons or counts.
      if (words.length > 1) put(`end of "${name}"`, words[words.length - 1])
    }
    return out
  }
  window.__kit = {
    // Whether it shows costs a style per ancestor, so only what matches is asked.
    find: (spec) => deep().filter((element) => matches(element, spec) && shown(element)),
    center: (element) => {
      const rect = element.getBoundingClientRect()
      return { ...box(element), cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2 }
    },
    box: (element) => box(element),
    shown,
    // The chain from the first element `spec` finds up to the body, across shadow roots.
    ancestors: (spec) => {
      const out = []
      let node = window.__kit.find(spec)[0]
      while (node && node !== document.body) {
        const info = describe(node)
        const cls = [...node.classList].slice(0, 10).join(" ")
        const shadow = node.getRootNode() instanceof ShadowRoot
        out.push(`${info.tag}${info.id ? "#" + info.id : ""}${info.label ? ` aria=${JSON.stringify(info.label)}` : ""}${info.role ? ` role=${info.role}` : ""} [${info.box.x},${info.box.y} ${info.box.w}x${info.box.h}]${cls ? ` .${cls}` : ""}${shadow ? " (in shadow)" : ""}`)
        node = node.parentElement ?? (shadow ? node.getRootNode().host : null)
      }
      return out
    },
    // Every visible text node on the page with its box and how it is drawn.
    texts: () => {
      const out = []
      const ranges = document.createRange()
      const walk = (node) => {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const value = walker.currentNode.nodeValue
          if (!value.trim()) continue
          const parent = walker.currentNode.parentElement
          if (!parent || UNREAD.includes(parent.tagName)) continue
          if (!shown(parent)) continue
          ranges.selectNodeContents(walker.currentNode)
          const rects = [...ranges.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0)
          if (!rects.length) continue
          const style = getComputedStyle(parent)
          let control = parent
          let label
          for (let node = parent; node && !label; node = node.parentElement ?? (node.getRootNode() instanceof ShadowRoot ? node.getRootNode().host : null)) {
            if (node.matches?.(CONTROL)) { control = node; label = labelOf(node) || ownText(node).slice(0, 60) || undefined }
          }
          out.push({
            text: value.replace(/\s+/g, " ").trim().slice(0, 120),
            box: { x: round(rects[0].left), y: round(rects[0].top), w: round(rects[rects.length - 1].right - rects[0].left), h: round(rects[0].height) },
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            color: stored(style.color),
            lineHeight: style.lineHeight,
            fontFamily: style.fontFamily.split(",")[0],
            control: label,
          })
        }
        for (const element of node.querySelectorAll("*")) if (element.shadowRoot) walk(element.shadowRoot)
      }
      walk(document)
      return out
    },
    // Every visible control on the page with how it is drawn.
    controls: () => deep().filter((element) => element.matches(CONTROL) && shown(element) && onScreen(element)).map(describe),
    // For a step that found nothing: what comes near `spec`, and everything there is to press or read, open menus and dialogs first.
    here: (spec) => {
      const all = deep(), wanted = String(spec.text ?? spec.contains ?? spec.label ?? spec.labelPrefix ?? "").replace(/\s+/g, " ").trim().toLowerCase()
      const flat = (value) => String(value ?? "").replace(/\s+/g, " ").trim()
      const cut = (value, from = 0) => {
        const start = from > 40 ? from - 20 : 0
        return `${start ? "…" : ""}${value.slice(start, start + 60)}${value.length > start + 60 ? "…" : ""}`
      }
      const around = (value) => JSON.stringify(cut(value, value.toLowerCase().indexOf(wanted)))
      const where = (element) => (!shown(element) ? ", not visible" : !onScreen(element) ? ", outside the window" : "")
      const kind = (element) => element.getAttribute("role") ?? element.tagName.toLowerCase()
      const near = new Set()
      if (wanted.length > 1) for (const element of all) {
        if (near.size >= 8) break
        if (["SCRIPT", "STYLE", "NOSCRIPT"].includes(element.tagName)) continue
        for (const [how, value] of [["label", labelOf(element)], ["placeholder", element.getAttribute("placeholder")], ["value", element.value]]) {
          if (flat(value).toLowerCase().includes(wanted)) near.add(`${kind(element)} with ${how} ${around(flat(value))}${where(element)}`)
        }
        const whole = flat(element.textContent)
        if (!whole.toLowerCase().includes(wanted) || [...element.children].some((child) => flat(child.textContent).toLowerCase().includes(wanted))) continue
        const has = (value) => flat(value).toLowerCase().includes(wanted)
        const split = !has(ownText(element)) ? ", in several elements, so no single one has it"
          : [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && has(node.nodeValue)) ? "" : ", in several pieces: { contains } finds it, waitText does not"
        near.add(`${kind(element)} with text ${around(whole)}${split}${where(element)}`)
      }
      const open = all.filter((element) => element.matches('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]') && shown(element))
      const inside = (element) => { for (let node = element; node; node = parentOf(node)) if (open.includes(node)) return true; return false }
      const visible = all.filter((element) => shown(element) && onScreen(element) && !["SCRIPT", "STYLE", "NOSCRIPT"].includes(element.tagName))
      const controls = visible.filter((element) => element.matches(CONTROL))
      const nameOf = (element) => cut(flat(labelOf(element) || element.getAttribute("placeholder") || element.textContent))
      const names = (list) => [...new Set(list.map(nameOf).filter(Boolean))]
      const named = new Set(names(controls))
      const words = (list) => [...new Set(list.map((element) => cut(flat(ownText(element)))).filter((text) => text && !named.has(text)))]
      const parts = (list, pressed) => ({ controls: names(pressed), texts: words(list) })
      return {
        near: [...near],
        open: open.length ? parts(visible.filter(inside), controls.filter(inside)) : undefined,
        page: parts(visible.filter((element) => !inside(element)), controls.filter((element) => !inside(element))),
      }
    },
    // One line per element under the elements `spec` finds, shadow roots included, for looking at a tree by eye.
    outline: (spec, maxDepth = 14) => {
      const lines = []
      const walk = (node, depth) => {
        for (const element of node.children) {
          const info = describe(element)
          const flags = [info.id && `#${info.id}`, info.role && `role=${info.role}`, info.label && `aria=${JSON.stringify(info.label)}`, info.text && `text=${JSON.stringify(info.text.slice(0, 40))}`,
            info.placeholder && `ph=${JSON.stringify(info.placeholder)}`, info.pressed && `pressed=${info.pressed}`, info.expanded && `expanded=${info.expanded}`, info.selected && `selected=${info.selected}`,
            info.checked && `checked=${info.checked}`, info.disabled && "disabled"].filter(Boolean).join(" ")
          const draw = info.box.w || info.box.h ? ` {fs ${info.fontSize} lh ${info.lineHeight} fw ${info.fontWeight} c ${info.color} bg ${info.bg} r ${info.radius} p ${info.padding} gap ${info.gap}}` : ""
          const cls = [...element.classList].slice(0, 14).join(" ")
          lines.push(`${" ".repeat(depth)}${info.tag}${info.box.w || info.box.h ? "" : " (empty)"} [${info.box.x},${info.box.y} ${info.box.w}x${info.box.h}]${flags ? ` ${flags}` : ""}${cls ? ` .${cls}` : ""}${draw}`)
          if (depth < maxDepth) walk(element, depth + 1)
          if (element.shadowRoot) walk(element.shadowRoot, depth)
        }
      }
      for (const root of window.__kit.find(spec)) walk(root, 0)
      return lines.join("\n")
    },
    text: () => {
      let text = ""
      const walk = (node) => {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) if (!UNREAD.includes(walker.currentNode.parentElement?.tagName)) text += walker.currentNode.nodeValue + "\n"
        for (const element of node.querySelectorAll("*")) if (element.shadowRoot) walk(element.shadowRoot)
      }
      walk(document)
      return text
    },
    // What a person sees move under `root`: every text and icon, once a frame, from the first input on.
    // Opacity and scale are multiplied up the tree, and height and width are what its scrolling or clipping parents let through, so
    // it does not matter which element an app animates, or how.
    // Without `contents` only the root itself is measured, which costs a busy page nearly nothing.
    record: (root, ms, contents = true) => new Promise((done) => {
      const frames = []
      area = undefined
      let start = null
      const begin = () => { start ??= performance.now() }
      for (const type of ["pointerdown", "pointermove", "keydown", "wheel"]) addEventListener(type, begin, { capture: true, once: true })
      const asked = performance.now()
      const tick = () => {
        const at = start === null ? -1 : performance.now() - start
        if (start !== null || !frames.length) frames.push([Math.max(0, Math.round(at)), seen(root, contents)])
        if (start === null && performance.now() - asked > 8000) return done({ error: "no input reached the page" })
        if (at < ms) requestAnimationFrame(tick)
        else done({ frames, start: performance.timeOrigin + start })
      }
      tick()
    }),
  }
})()
