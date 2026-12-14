import { useLayoutEffect, useState } from "react";
import { MobileRunProviderLogos } from "@/apps/MobileRunProviderLogos";
import { useGuestsStore } from "@/lib/guests/store";
import { useUIStore } from "@/stores/useUIStore";

import { mobileRunProviderCustomIcons, mobileRunProviderLogoSvg, mobileRunProviderLogosStates } from "../../../src/ui/mobile-run-provider-logos.states";
import { Tagger } from "./tag";

function tagLogos(root: HTMLElement) {
  for (const { id } of mobileRunProviderLogosStates) {
    const stack = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!stack) continue;
    stack.setAttribute("data-testid", id);
    Array.from(stack.children).forEach((cell, index) => {
      const cellID = `${id}-cell-${index}`;
      cell.setAttribute("data-testid", cellID);
      cell.firstElementChild?.setAttribute("data-testid", `${cellID}-logo`);
    });
  }
}

export function MobileRunProviderLogosFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { customProviderIcons, customProviderLogos } = useUIStore.getState();
    const { guests } = useGuestsStore.getState();
    const fetchOriginal = window.fetch;
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input.toString(), location.href).pathname;
      if (path.endsWith("/api/provider/cohere/logo")) return new Promise(() => undefined);
      if (path.endsWith("/api/provider/deepseek/logo")) return Promise.resolve(new Response(null, { status: 404 }));
      if (path.endsWith("/api/provider/mistral/logo") || path.endsWith("/api/guests/fixture-provider-logo/groq.svg")) {
        return Promise.resolve(new Response(mobileRunProviderLogoSvg, { headers: { "Content-Type": "image/svg+xml" } }));
      }
      return fetchOriginal(input, init);
    };
    const metadata = { mime: "image/svg+xml" as const, updatedAt: 1 };
    useUIStore.setState({
      customProviderIcons: mobileRunProviderCustomIcons,
      customProviderLogos: { cohere: metadata, deepseek: metadata, mistral: metadata },
    });
    useGuestsStore.setState({
      guests: [{ id: "fixture-provider-logo", name: "Fixture", icon: "fixture.svg", providerLogos: { groq: "groq.svg" },
        capabilities: { requested: [], granted: [] } }],
    });
    setReady(true);
    return () => {
      window.fetch = fetchOriginal;
      useUIStore.setState({ customProviderIcons, customProviderLogos });
      useGuestsStore.setState({ guests });
    };
  }, []);

  return ready ? (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {mobileRunProviderLogosStates.map(({ id, width, direction, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex", alignItems: "center" }}>
          <MobileRunProviderLogos {...props} />
        </div>
      ))}
      <Tagger apply={tagLogos} />
    </div>
  ) : null;
}
