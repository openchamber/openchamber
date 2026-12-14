import { useEffect, useState } from "react";

import { MobileProjectIcon } from "@/apps/MobileProjectIcon";
import { useI18n, useI18nStore } from "@/lib/i18n";

import { mobileProjectIconPng, mobileProjectIconStates } from "../../../src/ui/mobile-project-icon.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const imageResponses = new Map(
  mobileProjectIconStates.map(({ props, imageResponse }) => [`/api/projects/${props.project.id}/icon`, imageResponse] as const),
);

function tag(root: HTMLElement) {
  for (const { id, props } of mobileProjectIconStates) {
    const icon = root.querySelector(`[data-testid="${id}-frame"] > span`);
    icon?.setAttribute("data-testid", id);
    if (props.size !== "xs" && props.project.iconImage) {
      icon?.firstElementChild?.setAttribute("data-testid", `${id}-tile`);
    }
    icon?.querySelector("svg")?.setAttribute("data-testid", `${id}-glyph`);
    icon?.querySelector("img")?.setAttribute("data-testid", `${id}-image`);
  }
}

function IconFrames() {
  const { t, locale } = useI18n();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const fetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.origin === location.origin) {
        switch (imageResponses.get(url.pathname)) {
          case "ready":
            return new Response(Uint8Array.from(atob(mobileProjectIconPng), (byte) => byte.charCodeAt(0)), {
              headers: { "Content-Type": "image/png" },
            });
          case "missing":
            return new Response(null, { status: 404 });
          case "invalid":
            return new Response(new TextEncoder().encode("invalid"), { headers: { "Content-Type": "image/png" } });
          case "pending":
            return new Promise<Response>(() => {});
        }
      }
      return fetch(input, init);
    };
    void useI18nStore.getState().setLocale("ar");
    setReady(true);
    return () => { globalThis.fetch = fetch; };
  }, []);

  if (!ready || locale !== "ar") return null;

  return (
    <div dir="ltr" className="flex flex-col items-start gap-3 p-4 antialiased">
      {mobileProjectIconStates.map(({ id, width, direction, props, projectLabel }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex items-center gap-2" style={{ width }}>
          <MobileProjectIcon project={props.project} size={props.size} />
          {projectLabel ? (
            <span data-testid={`${id}-label`} className="text-start text-[14px] leading-[20px]">
              {t("mobile.sessions.newChatCta", { project: projectLabel })}
            </span>
          ) : null}
        </div>
      ))}
      <Tagger apply={tag} />
    </div>
  );
}

export function MobileProjectIconFixture() {
  return (
    <LogoProviders>
      <IconFrames />
    </LogoProviders>
  );
}
