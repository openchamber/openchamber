import { effect, signal } from "nsh";
import type { PartLink } from "openchamber-native";

import { getExternalFaviconUrl } from "@/lib/url";

import { LinkFavicon } from "./markdown-link";
import type { MarkdownFileReferences } from "./markdown-link";

export function MarkdownLinkIcon(props: { link: PartLink; files: MarkdownFileReferences | null; settled: () => boolean }) {
  const namesFile = signal(false);
  effect(() => {
    const { text } = props.link;
    namesFile.set(false);
    if (!props.files || !text || !props.settled()) return;
    let live = true;
    void props.files.confirm(text, "path").then((path) => { if (live && path) namesFile.set(true); });
    return () => { live = false; };
  });
  return () => {
    const src = namesFile() ? null : getExternalFaviconUrl(props.link.url);
    return src ? <LinkFavicon testID="markdown-link-icon" src={src} /> : null;
  };
}
