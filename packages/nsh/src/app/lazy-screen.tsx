import type { JSX } from "nsh";

import { loadSurface } from "./load-surface";

type Screen<P> = (props: P) => JSX.Element;

export function lazyScreen<P extends object>(load: () => Promise<Screen<P>>, onFailure?: () => void, needed: (props: P) => boolean = () => true): Screen<P> {
  let kept: { Screen: Screen<P> } | undefined;
  return function LazyScreen(props: P) {
    if (kept) return <kept.Screen {...props} />;
    const loaded = loadSurface(() => needed(props), async () => (kept ??= { Screen: await load() }), onFailure);
    return (
      <>{() => {
        const surface = loaded();
        return surface ? <surface.Screen {...props} /> : null;
      }}</>
    );
  };
}
