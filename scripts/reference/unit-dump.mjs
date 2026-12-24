/**
 * The unit dump of packages/nsh: every element with a test id in a unit's
 * fixture (`#fixture`), its box relative to the fixture, fill, text color,
 * border, radius, padding, font, and its colors while hovered and pressed
 * (forced pseudo classes). Its shape is the one `units/<unit>/react.*.layout.json`
 * holds, which the unit's behavior test imports;
 * packages/nsh/DOCUMENTATION.md (*Proving a unit*) describes it.
 */

const HELPERS = String.raw`(() => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const rgba = (css) => {
    if (!css || css === "transparent") return [0, 0, 0, 0];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const hex = ([r, g, b, a]) => "#" + [r, g, b, Math.round(a * 255)].map((v) => v.toString(16).padStart(2, "0")).join("");
  const layer = document.head.appendChild(document.createElement("i"));
  const exact = (css) => {
    layer.style.color = "";
    layer.style.color = "color(from " + css + " srgb r g b / alpha)";
    const channels = /^color\(srgb (\S+) (\S+) (\S+)(?: \/ (\S+))?\)$/.exec(getComputedStyle(layer).color);
    if (!channels) throw new Error("not a color: " + css);
    return channels.slice(1).map((value) => value === undefined ? 1 : value === "none" ? 0 : Number(value));
  };
  const over = (top, under) => {
    const a = top[3] + under[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    const mix = (i) => Math.round((top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a * 255 + 5e-4);
    return [mix(0), mix(1), mix(2), a];
  };
  const firstStop = (image) => {
    const match = /^linear-gradient\((.*)\)$/.exec(image.trim());
    if (!match) return null;
    const parts = [];
    let depth = 0, start = 0;
    for (let i = 0; i < match[1].length; i++) {
      const c = match[1][i];
      if (c === "(") depth++;
      else if (c === ")") depth--;
      else if (c === "," && depth === 0) { parts.push(match[1].slice(start, i)); start = i + 1; }
    }
    parts.push(match[1].slice(start));
    const stop = parts.find((p) => !/^\s*(to |-?[\d.]+(deg|turn|rad))/.test(p));
    return stop ? stop.trim().replace(/\s+-?[\d.]+(%|px)$/, "") : null;
  };
  const colors = (el) => {
    const s = getComputedStyle(el);
    let bg = rgba(s.backgroundColor);
    const stop = s.backgroundImage !== "none" ? firstStop(s.backgroundImage) : null;
    if (stop) bg = over(exact(stop), exact(s.backgroundColor));
    return {
      background: bg[3] === 0 ? null : hex(bg),
      color: hex(rgba(s.color)),
      border: parseFloat(s.borderTopWidth) > 0 ? { width: parseFloat(s.borderTopWidth), color: hex(rgba(s.borderTopColor)) } : null,
      opacity: parseFloat(s.opacity),
    };
  };
  const dump = () => {
    const root = document.getElementById("fixture");
    const origin = root.getBoundingClientRect();
    const box = (r) => ({ x: r.left - origin.left, y: r.top - origin.top, width: r.width, height: r.height });
    // Text the page does not paint: under display: none, visibility: hidden, or content-visibility:
    // hidden (a closed <details>, whose content keeps its boxes and its place below the summary).
    const painted = (node) => node.parentElement?.getClientRects().length > 0 &&
      node.parentElement.checkVisibility({ visibilityProperty: true });
    const ownText = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let text = "";
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement?.closest("[data-testid]") === el && painted(node)) text += node.textContent;
      }
      return text;
    };
    // A box that ends a line with an ellipsis paints its text up to its content edge; a range
    // still reports the glyphs past it, which nobody sees.
    const ellipsisClips = (node) => {
      const clips = [];
      for (let at = node.parentElement; at && at !== root; at = at.parentElement) {
        const s = getComputedStyle(at);
        if (s.textOverflow !== "ellipsis" || s.overflowX === "visible") continue;
        const r = at.getBoundingClientRect();
        const left = r.left + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft);
        const right = r.right - parseFloat(s.borderRightWidth) - parseFloat(s.paddingRight);
        clips.push([left, right]);
      }
      return clips;
    };
    const textHost = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.textContent.trim() && node.parentElement?.closest("[data-testid]") === el && painted(node)) return node.parentElement;
      }
      return el;
    };
    const textExtent = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim() || node.parentElement?.closest("[data-testid]") !== el || !painted(node)) continue;
        const clips = ellipsisClips(node);
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width === 0 && rect.height === 0) continue;
          let [from, to] = [rect.left, rect.right];
          for (const [clipLeft, clipRight] of clips) [from, to] = [Math.max(from, clipLeft), Math.min(to, clipRight)];
          if (to <= from) continue;
          left = Math.min(left, from);
          top = Math.min(top, rect.top);
          right = Math.max(right, to);
          bottom = Math.max(bottom, rect.bottom);
        }
      }
      return left === Infinity ? null : box({ left, top, width: right - left, height: bottom - top });
    };
    const nodes = [...document.querySelectorAll("[data-testid]")].filter((el) => el !== root).map((el) => {
      const s = getComputedStyle(el);
      const t = getComputedStyle(textHost(el));
      const text = ownText(el);
      let effectiveOpacity = 1;
      for (let at = el; at; at = at === root ? null : at.parentElement) effectiveOpacity *= parseFloat(getComputedStyle(at).opacity);
      return {
        testID: el.dataset.testid,
        effectiveOpacity,
        kind: "view",
        bounds: box(el.getBoundingClientRect()),
        ...colors(el),
        ...(text ? { color: colors(textHost(el)).color } : {}),
        radius: parseFloat(s.borderTopLeftRadius),
        padding: { left: parseFloat(s.paddingLeft), right: parseFloat(s.paddingRight) },
        text: text || null,
        textBounds: text ? textExtent(el) : null,
        font: { size: parseFloat(t.fontSize), weight: Number(t.fontWeight), lineHeight: parseFloat(t.lineHeight) || null, family: t.fontFamily },
        shadow: s.boxShadow === "none" ? null : s.boxShadow,
      };
    });
    const page = colors(root);
    return { root: { width: origin.width, height: origin.height, background: page.background, color: page.color }, nodes };
  };
  window.__reference = { colors, dump };
  return true;
})()`

/** The fixture's dump, with each node's colors hovered and pressed. Leaves no pseudo class forced. */
export const dumpUnit = async (page) => {
  const { client } = page
  await client.send("DOM.enable")
  await client.send("CSS.enable")
  await page.evaluate(HELPERS)
  const dump = await page.evaluate("window.__reference.dump()")
  const { root } = await client.send("DOM.getDocument", { depth: 0 })
  for (const node of dump.nodes) {
    const { nodeId } = await client.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-testid=${JSON.stringify(node.testID)}]` })
    // The fonts Chromium drew the element's text with, fallbacks included: which font a glyph came from
    // explains a width or baseline the NSH side gets from another one.
    if (node.text) {
      const { fonts } = await client.send("CSS.getPlatformFontsForNode", { nodeId })
      node.fonts = fonts.map((font) => ({ family: font.familyName, postScriptName: font.postScriptName, glyphs: font.glyphCount }))
    }
    node.states = {}
    for (const pseudo of ["hover", "active"]) {
      await client.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: pseudo === "active" ? ["hover", "active"] : ["hover"] })
      node.states[pseudo] = await page.evaluate(`window.__reference.colors(document.querySelector(${JSON.stringify(`[data-testid=${JSON.stringify(node.testID)}]`)}))`)
    }
    await client.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] })
  }
  return dump
}
