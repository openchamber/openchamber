import { useLayoutEffect, useState } from "react";

import { GuestIcon, GuestIconMask } from "@/components/layout/GuestRailIcon";
import { useGuestsStore } from "@/lib/guests/store";

import { fixtureIconPaths, fixtureSvg, guestRailIconStates } from "../../../src/ui/guest-rail-icon.states";
import { Tagger } from "./tag";

export function GuestIconMaskFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const { guests } = useGuestsStore.getState();
    useGuestsStore.setState({
      guests: [{
        id: "rail-fixture",
        name: "Fixture",
        icon: "ready.svg",
        version: "1.0.0",
        capabilities: { requested: [], granted: [] },
      }],
    });
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      if (path === fixtureIconPaths.ready) {
        return Promise.resolve(new Response(fixtureSvg, { headers: { "Content-Type": "image/svg+xml" } }));
      }
      if (path === fixtureIconPaths.failed) {
        return Promise.resolve(new Response("<html></html>", { headers: { "Content-Type": "text/html" } }));
      }
      if (path === fixtureIconPaths.pending) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        });
      }
      return originalFetch(request, init);
    };
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      useGuestsStore.setState({ guests });
    };
  }, []);

  return ready ? (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
      <Tagger apply={(root) => {
        for (const { id } of guestRailIconStates) {
          root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild?.setAttribute("data-testid", id);
        }
      }} />
      {guestRailIconStates.map((state) => (
        <div
          key={state.id}
          dir={state.direction}
          data-testid={`${state.id}-frame`}
          className="flex items-center gap-2"
          style={{ width: state.width }}
        >
          {state.component === "mask"
            ? <GuestIconMask src={state.props.src} className={state.props.className} />
            : <GuestIcon icon={state.props.icon} iconSrc={state.props.iconSrc} className={state.props.className} />}
          {state.label ? <span data-testid={`${state.id}-label`} className="text-[14px] leading-5">{state.label}</span> : null}
        </div>
      ))}
    </div>
  ) : null;
}
