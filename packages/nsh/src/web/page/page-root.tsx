import { signal, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { childrenMadeOnce } from "../../ui/children-made-once";
import { MainCollisionBoundary } from "../../ui/dropdown-menu/main-collision-boundary";
import { pageLayer } from "./layer";
import { InFrame, PageHost, pageRoots } from "./page-host";
import { inPage, pageSeam, type PageSeam } from "./seam";
import { EngineArea, EngineLayer } from "./start/engine-part";
import { asksForAny, pageDraws, pageKeeps, type Surface } from "./surfaces";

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

const onPage = (surface: Surface, seam: PageSeam): boolean => pageKeeps(surface, { paged: seam.paged(), inFrame: InFrame() }, seam.root.ownerDocument.defaultView.location.search);

export function drawnOn<T>(surface: Surface, render: () => T): T {
  const seam = pageSeam();
  if (!seam) return render();
  const on = onPage(surface, seam);
  return seam.paged() === on ? render() : seam.within(on, render);
}

function InsideFrame(props: { surface: Surface; over?: boolean; children: () => JSX.Element }) {
  if (onPage(props.surface, pageSeam()!)) return <InFrame.Provider value={false}>{props.children}</InFrame.Provider>;
  if (props.over) return <EngineLayer>{props.children()}</EngineLayer>;
  const area = signal<ViewRef | null>(null);
  return (
    <EngineArea class="h-full min-h-0 w-full">
      <View ref={area.set} class="min-h-0 flex-1">
        <MainCollisionBoundary.Provider value={area}>{props.children()}</MainCollisionBoundary.Provider>
      </View>
    </EngineArea>
  );
}

export function LayerOf(props: { surface: Surface; children: JSX.Element }) {
  const seam = pageSeam();
  if (!seam?.paged() || onPage(props.surface, seam)) return childrenMadeOnce(props);
  return <EngineLayer>{props.children}</EngineLayer>;
}

export function PageRoot(props: { surface: Surface; over?: boolean; children: () => JSX.Element }) {
  const seam = pageSeam();
  if (seam?.paged()) return <InsideFrame surface={props.surface} over={props.over}>{props.children}</InsideFrame>;
  if (!seam || !pageDraws(props.surface, seam)) return props.children();
  const layer = pageLayer(seam);
  const hold = (host: ViewRef) => {
    const root = layer.root();
    if (props.over) root.classList.add("pg-over");
    pageRoots.set(host, root);
    seam.hold(host, root);
    seam.within(true, () => layer.insert(root, <PageHost.Provider value={host}><InFrame.Provider value={props.surface === "shell"}>{props.children}</InFrame.Provider></PageHost.Provider>));
  };
  return (
    props.over ? <View class="absolute inset-0 z-50" style={{ pointerEvents: "box-none" }} ref={hold} /> : <View class="h-full min-h-0 w-full" ref={hold} />
  );
}
