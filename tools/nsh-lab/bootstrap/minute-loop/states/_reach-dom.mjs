// Inject into CDP page expressions. Open shadow roots are traversed without modifying the page.
export const DEEP_DOM = `
function* deepElements(selector, root = document) {
  yield* root.querySelectorAll(selector);
  for (const host of root.querySelectorAll('*')) {
    if (host.shadowRoot) yield* deepElements(selector, host.shadowRoot);
  }
}
function deepParent(node) {
  return node.assignedSlot || node.parentElement || node.getRootNode().host || null;
}
function deepContains(ancestor, node) {
  for (let e = node; e; e = deepParent(e)) if (e === ancestor) return true;
  return false;
}
function deepHit(x, y) {
  let e = document.elementFromPoint(x, y);
  while (e?.shadowRoot) {
    const child = e.shadowRoot.elementFromPoint(x, y);
    if (!child || child === e) break;
    e = child;
  }
  return e;
}
function deepPoint(e) {
  const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  if (r.width <= 0 || r.height <= 0 || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
  const hit = deepHit(x, y);
  return hit && (deepContains(e, hit) || deepContains(hit, e)) ? {x, y} : null;
}
`;
