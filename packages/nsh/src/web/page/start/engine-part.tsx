import { View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { pageLayer } from "../layer";
import { PageHost } from "../page-host";
import { pageSeam } from "../seam";
import { elementOf } from "../view-ref";
import { engineReady } from "./engine";

const TEXT = "text-[1rem] leading-[1.5] font-normal text-foreground antialiased";

export function EngineArea(props: { class: string; children: JSX.Element }) {
  const seam = pageSeam();
  if (!seam?.paged()) return <>{props.children}</>;
  const layer = pageLayer(seam);
  const draw = () => layer.component("EngineArea", { class: "absolute inset-0" }, (given) => <View {...given}><View class={`flex-1 ${TEXT}`}>{props.children}</View></View>);
  const fill = (box: ViewRef) => {
    const element = elementOf(box);
    if (element) layer.insert(element, () => engineReady() ? seam.reactive.untracked(draw) : null);
  };
  return <View class={props.class} ref={fill} />;
}

export function EngineLayer(props: { children: JSX.Element }) {
  const seam = pageSeam();
  const host = seam?.paged() ? PageHost() : null;
  if (!seam || !host) return <>{props.children}</>;
  const draw = () => <View class={`absolute inset-0 ${TEXT}`} style={{ pointerEvents: "box-none" }}>{props.children}</View>;
  seam.within(false, () => {
    seam.engine.append(host, () => engineReady() ? seam.reactive.untracked(draw) : null);
  });
  return null;
}
