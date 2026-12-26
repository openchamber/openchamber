import { ChatPages } from "openchamber-native";
import type { PatchDiffProps, PartImageProps, ToolDiffProps, ToolOutputProps } from "openchamber-native";

import type { PageNode } from "../dom";
import { tokenLooks } from "../markdown/code";
import { defineTypedComponent } from "../markdown/page";
import { useTokenSheet } from "../markdown/token-sheet";
import type { PagePiece } from "../piece";
import type { PageProps } from "../seam";
import { drawDiff } from "./diff";
import { drawRuns } from "./runs";

const OUTPUT_PROPS = new Set(["partId", "language", "plainSurface"]);
let watches = 0;
const DIFF_PROPS = new Set(["partId", "fileIndex", "patch", "split"]);

export const defineToolBodies: PagePiece = ({ seam, element, prop, spread, make }) => {
  const { renderEffect, computed, signal, cleanup, untracked } = seam.reactive;

  const changes = (partId: () => string) => {
    const changed = signal(0);
    renderEffect(() => {
      const watch = ++watches;
      void ChatPages.watchTool(watch, partId(), () => changed.set(untracked(changed) + 1));
      cleanup(() => { void ChatPages.unwatchTool(watch); });
    });
    return changed;
  };

  defineTypedComponent<ToolOutputProps>("ToolOutput", (props, given) => {
    useTokenSheet(seam);
    const scroll = element("scroll");
    const text = make("text", undefined, "pg-code ch-out");
    prop(text, "selectable", true);
    spread(scroll, given, OUTPUT_PROPS);
    renderEffect(() => prop(scroll, "class", props.plainSurface ? "max-h-[46vh]" : "max-h-[368px] rounded-md border border-tools-border bg-surface-muted"));
    renderEffect(() => text.classList.toggle("ch-out-plain", props.plainSurface === true));
    scroll.appendChild(text);
    const partId = computed(() => props.partId);
    const changed = changes(partId);
    let shown = "";
    let colored = false;
    let node: (PageNode & { appendData?(more: string): void }) | null = null;
    renderEffect(() => {
      changed();
      const { text: next, runs } = ChatPages.output(partId(), props.language ?? null, props.plainSurface === true);
      if (runs) {
        if (colored && next === shown) return;
        text.replaceChildren();
        drawRuns(text, next, runs, tokenLooks().classOf);
        node = null;
      } else if (node?.appendData && next.startsWith(shown)) {
        if (next.length > shown.length) node.appendData(next.slice(shown.length));
      } else {
        node = text.ownerDocument.createTextNode(next);
        text.replaceChildren(node);
      }
      text.classList.toggle("ch-out-done", Boolean(runs));
      shown = next;
      colored = Boolean(runs);
    });
    return scroll;
  });

  const diff = (given: PageProps, patch: () => string | null | undefined, split: () => boolean) => {
    useTokenSheet(seam);
    const root = make("view", undefined, "pg-code ch-diff");
    spread(root, given, DIFF_PROPS);
    prop(root, "selectable", true);
    const drawn = computed(() => {
      const text = patch();
      return text ? ChatPages.diff(text, split()) : "";
    });
    renderEffect(() => drawDiff(root, drawn() ? JSON.parse(drawn()) : { split: false, digits: 1, rows: [] }, tokenLooks().classOf));
    return root;
  };

  defineTypedComponent<ToolDiffProps>("ToolDiff", (props, given) => {
    const partId = computed(() => props.partId);
    const changed = changes(partId);
    const patch = computed(() => {
      changed();
      return ChatPages.patch(partId(), props.fileIndex ?? null);
    });
    return diff(given, patch, () => props.split === true);
  });

  defineTypedComponent<PatchDiffProps>("PatchDiff", (props, given) => diff(given, () => props.patch, () => props.split === true));

  defineTypedComponent<PartImageProps>("PartImage", (props) => {
    const image = element("image");
    prop(image, "class", "h-full w-full object-cover");
    renderEffect(() => prop(image, "src", ChatPages.image(props.partId)));
    return image;
  });
};
