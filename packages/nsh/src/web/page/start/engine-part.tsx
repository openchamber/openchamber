import { computed, signal, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { childrenMadeOnce } from "../../../ui/children-made-once";
import { pageLayer } from "../layer";
import { PageHost } from "../page-host";
import { type PageSeam, pageSeam } from "../seam";
import { elementOf } from "../view-ref";
import { engineReady } from "./engine";

const TEXT = "text-[1rem] leading-[1.5] font-normal text-foreground antialiased";

declare module "../dom" {
  interface PageDocument {
    readonly visibilityState: string;
  }
  interface PageWindow {
    requestAnimationFrame(run: () => void): number;
  }
}

const framed = signal(false);
let asked = false;

function mayDraw(seam: PageSeam): boolean {
  if (!asked) {
    asked = true;
    const document = seam.root.ownerDocument;
    const go = () => framed.set(true);
    if (document.visibilityState === "hidden") go();
    else {
      document.defaultView.requestAnimationFrame(() => { setTimeout(go, 0); });
      document.addEventListener("visibilitychange", go);
    }
  }
  return framed() && engineReady();
}

export function EngineArea(props: { class: string; children: JSX.Element }) {
  const seam = pageSeam();
  if (!seam?.paged()) return childrenMadeOnce(props);
  const layer = pageLayer(seam);
  const draw = () => layer.component("EngineArea", { class: "absolute inset-0" }, (given) => <View {...given}><View class={`flex-1 ${TEXT}`}>{props.children}</View></View>);
  const fill = (box: ViewRef) => {
    const element = elementOf(box);
    if (element) layer.insert(element, () => mayDraw(seam) ? seam.reactive.untracked(draw) : null);
  };
  return <View class={props.class} ref={fill} />;
}

export function EngineLayer(props: { children: JSX.Element }) {
  const seam = pageSeam();
  const host = seam?.paged() ? PageHost() : null;
  if (!seam || !host) return childrenMadeOnce(props);
  const draw = () => <View class={`absolute inset-0 ${TEXT}`} style={{ pointerEvents: "box-none" }}>{props.children}</View>;
  const { renderEffect, untracked, cleanup } = seam.reactive;
  renderEffect(() => {
    if (!mayDraw(seam)) return;
    seam.within(false, () => {
      const node = untracked(draw);
      seam.engine.append(host, node);
      cleanup(() => { if (seam.engine.isNode(node)) seam.engine.remove(host, node); });
    });
  });
  return null;
}

export function WhenStarted(props: { children: JSX.Element }) {
  const seam = pageSeam();
  if (!seam?.paged()) return childrenMadeOnce(props);
  const may = computed(() => mayDraw(seam));
  return <>{() => may() ? seam.reactive.untracked(() => props.children) : null}</>;
}
