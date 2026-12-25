import { View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { PageHost, pageLayer } from "./layer";
import { pageSeam } from "./seam";
import { pageDraws, type Surface } from "./surfaces";

export function PageRoot(props: { surface: Surface; children: () => JSX.Element }) {
  const seam = pageSeam();
  if (!seam || seam.paged() || !pageDraws(props.surface, seam)) return props.children();
  const layer = pageLayer(seam);
  const hold = (host: ViewRef) => {
    const root = layer.root();
    seam.hold(host, root);
    seam.within(true, () => layer.insert(root, <PageHost.Provider value={host}>{props.children}</PageHost.Provider>));
  };
  return (
    <View class="h-full min-h-0 w-full" ref={hold} />
  );
}
