import type { PageElement } from "../dom";

export function drawRuns(parent: PageElement, text: string, runs: readonly number[], classOf: readonly string[], step: 2 | 3 = 2): void {
  const document = parent.ownerDocument;
  const span = (host: PageElement, name: string) => {
    const made = document.createElement("span");
    made.className = name;
    host.appendChild(made);
    return made;
  };
  let host = parent;
  let marked = false;
  let from = 0;
  let to = 0;
  let look = "";
  const put = () => {
    if (from === to) return;
    (look ? span(host, look) : host).appendChild(document.createTextNode(text.slice(from, to)));
    from = to;
  };
  for (let i = 0; i < runs.length; i += step) {
    const next = classOf[runs[i + 1]!] ?? "";
    const changed = step === 3 && runs[i + 2] === 1;
    if (next !== look || changed !== marked) put();
    if (changed !== marked) host = changed ? span(parent, "ch-dw") : parent;
    marked = changed;
    look = next;
    to += runs[i]!;
  }
  put();
}
