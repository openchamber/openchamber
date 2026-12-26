import { View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { pageLayer } from "./layer";
import { PageHost, pageRoots } from "./page-host";
import { inPage, pageSeam } from "./seam";
import { asksForAny, pageDraws, type Surface } from "./surfaces";

export function startPageLayer(): void {
  const seam = pageSeam();
  if (seam && asksForAny(seam.root.ownerDocument.defaultView.location.search)) pageLayer(seam);
}

const placesOnPage = new WeakSet<object>();

export function drawnHere<T extends object>(place: T): T {
  if (inPage()) placesOnPage.add(place);
  return place;
}

export function drawnFor<Place extends object, T>(place: Place, render: () => T): T {
  const seam = pageSeam();
  const onPage = placesOnPage.has(place);
  return !seam || seam.paged() === onPage ? render() : seam.within(onPage, render);
}

export function drawnOn<T>(surface: Surface, render: () => T): T {
  const seam = pageSeam();
  return !seam || seam.paged() || !pageDraws(surface, seam) ? render() : seam.within(true, render);
}

export function PageRoot(props: { surface: Surface; over?: boolean; children: () => JSX.Element }) {
  const seam = pageSeam();
  if (!seam || seam.paged() || !pageDraws(props.surface, seam)) return props.children();
  const layer = pageLayer(seam);
  const hold = (host: ViewRef) => {
    const root = layer.root();
    if (props.over) root.classList.add("pg-over");
    pageRoots.set(host, root);
    seam.hold(host, root);
    seam.within(true, () => layer.insert(root, <PageHost.Provider value={host}>{props.children}</PageHost.Provider>));
  };
  return (
    props.over ? <View class="absolute inset-0 z-50" style={{ pointerEvents: "box-none" }} ref={hold} /> : <View class="h-full min-h-0 w-full" ref={hold} />
  );
}
