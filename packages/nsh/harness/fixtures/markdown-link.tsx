import { host, View } from "nsh";

import { MarkdownInlineCode, MarkdownLink } from "../../src/ui/markdown-link";
import type { MarkdownHrefKind } from "../../src/ui/markdown-link";
import { markdownLinkStates } from "../../src/ui/markdown-link.states";
import { probe } from "../probe";

const external = (href: string): MarkdownHrefKind => ({
  skill: null,
  agent: null,
  attachment: null,
  session: null,
  extensionInstall: null,
  app: false,
  file: null,
  folder: null,
  probeHref: false,
  external: href.startsWith("https://"),
  desktopMailto: false,
});

export function MarkdownLinkFixture() {
  const behavior = host.params.behavior === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground text-[14px] leading-[23px]">
      {markdownLinkStates.filter((state) => behavior || !state.behaviorOnly).map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row" style={{ width: 420 }}>
          {state.kind === "code" ? (
            <MarkdownInlineCode
              testID={state.id}
              confirmedFile={(raw) => (raw === "src/lib/cache.ts" ? "/repo/src/lib/cache.ts" : null)}
              openFile={(raw, path) => probe(`${state.id}:open-file:${raw}:${path}`)()}
            >
              {state.text}
            </MarkdownInlineCode>
          ) : (
            <MarkdownLink
              testID={state.id}
              href={state.href}
              text={state.text}
              guestIdentifier={state.href ? null : state.text}
              guestAction={(identifier) => ({ label: `Open ${identifier} in Linear`, activate: probe(`${state.id}:guest:${identifier}`) })}
              classify={(href) => (href.startsWith("http") ? external(href) : external(""))}
              activate={(href) => probe(`${state.id}:open:${href}`)()}
              showPreview={(href) => href.startsWith("http://localhost")}
              openPreview={(href) => probe(`${state.id}:preview:${href}`)()}
            >
              {state.text}
            </MarkdownLink>
          )}
        </View>
      ))}
    </View>
  );
}
