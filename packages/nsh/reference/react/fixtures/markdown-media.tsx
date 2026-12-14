import { useLayoutEffect, useMemo, useState } from "react";

import { MarkdownImage, MarkdownParagraph, MarkdownPicture, MarkdownSource, MarkdownVideo } from "@/components/chat/markdown/MarkdownMedia";
import { MarkdownMediaLinkContext, MarkdownMediaOwner, MediaContext } from "@/components/chat/markdown/markdown-media-context";
import { I18nProvider } from "@/lib/i18n";

import {
  BARE_CLIP, IMAGE_ROW, MEDIA_FRAME, PHOTO, PNG, PROSE, REMOTE, SELECTED, THEME_PNG, VIDEO_PARAGRAPH, WIDE,
  markdownMediaStates, type MarkdownMediaState,
} from "../../../src/ui/markdown-media.states";
import { Tagger } from "./tag";

const clip = new URL("../../../units/markdown-media/clip.mp4", import.meta.url).href;
const ROW_PNG = new URL("../../../units/markdown-media/row.png", import.meta.url).href;
const WIDE_PNG = new URL("../../../units/markdown-media/wide.png", import.meta.url).href;

function MediaCase({ state, externalOpened }: { state: MarkdownMediaState; externalOpened: boolean }) {
  const { id, width, direction, props: { mode, settled = true, linked = false, ...props } } = state;
  const [opened, setOpened] = useState(false);
  const owner = useMemo(() => {
    const owner = new MarkdownMediaOwner({ mode: mode ?? "local", directory: "/fixture", sessionId: id, messageId: id });
    owner.resolve = async (source, video) => {
      if (state.result === "failed") throw new Error("Missing fixture media");
      if (state.result === "pending" && (state.kind !== "picture" || source !== PHOTO)) return new Promise(() => {});
      if (video) return clip;
      return source === WIDE ? WIDE_PNG : source === SELECTED ? THEME_PNG : state.kind === "paragraph" ? ROW_PNG : PNG;
    };
    return owner;
  }, [id, mode, state]);
  useLayoutEffect(() => {
    owner.connect();
    return () => owner.disconnect();
  }, [owner]);
  const media = mode ? {
    mode, owner, settled,
    documentAssets: state.kind === "picture" ? { colorScheme: state.scheme, filePath: "/fixture/doc.md", workspaceRoot: "/fixture", onOpenFile: () => {} } : undefined,
    onShowPopup: "gallery" in state && state.gallery ? () => setOpened(true) : undefined,
  } : null;
  return (
    <div style={{ width: MEDIA_FRAME.column }}>
      <div data-testid={id} dir={direction} style={{ width, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
        <MediaContext.Provider value={media}>
          <MarkdownMediaLinkContext.Provider value={linked}>
            {state.kind === "image" && <MarkdownImage {...props}
              width={mode === "document" ? 72 : undefined} height={mode === "document" ? 48 : undefined} />}
            {state.kind === "video" && <MarkdownVideo {...props} />}
            {state.kind === "picture" && <MarkdownPicture>
              <MarkdownSource srcSet={`${SELECTED} 1x`} media="(prefers-color-scheme: dark)" />
              <MarkdownImage src={state.altOnly ? undefined : PHOTO} alt={props.alt} />
            </MarkdownPicture>}
            {state.kind === "paragraph" && <MarkdownParagraph style={{ width: "100%" }} node={state.content === "images" ? IMAGE_ROW : state.content === "video" ? VIDEO_PARAGRAPH : undefined}>
              {state.content === "images" ? <>
                <MarkdownImage src={PHOTO} />
                <MarkdownImage src={WIDE} />
              </> : state.content === "video" ? BARE_CLIP : PROSE}
            </MarkdownParagraph>}
          </MarkdownMediaLinkContext.Provider>
        </MediaContext.Provider>
        {(opened || externalOpened && id === "markdown-media-external") && <div data-testid={`${id}-opened`} style={{ width: 1, height: 1 }} />}
      </div>
    </div>
  );
}

function tag(root: HTMLElement) {
  const media = (element: Element | undefined | null, id: string) => {
    if (!element) return;
    const label = element.matches("[data-oc-media-label]") ? element : element.querySelector("[data-oc-media-label]");
    const mediaBox = element.matches("span:not([data-oc-media-label])") ? element : null;
    const image = element.matches("img") ? element : element.querySelector("img");
    const button = element.querySelector("button");
    const video = element.querySelector("video");
    (label?.closest("a") ?? label)?.setAttribute("data-testid", `${id}-label`);
    mediaBox?.setAttribute("data-testid", `${id}-media`);
    if (image && !image.classList.contains("hidden")) image.setAttribute("data-testid", `${id}-image`);
    if (button && !button.classList.contains("hidden")) button.setAttribute("data-testid", `${id}-gallery`);
    if (video && !video.hidden) video.setAttribute("data-testid", `${id}-video`);
  };
  for (const { id, kind } of markdownMediaStates) {
    const first = root.querySelector(`[data-testid="${id}"]`)?.firstElementChild;
    if (!first) continue;
    if (kind === "paragraph") {
      first.setAttribute("data-testid", `${id}-paragraph`);
      if (first.firstElementChild?.matches("span[data-oc-media-source]")) {
        if (first.children.length === 2) {
          media(first.children.item(0), `${id}-first`);
          media(first.children.item(1), `${id}-second`);
        } else {
          media(first.firstElementChild, id);
        }
      }
    } else if (kind === "picture") {
      first.setAttribute("data-testid", `${id}-picture`);
      media(first.querySelector(":scope > :not(source)"), id);
    } else {
      media(first, id);
    }
  }
}

export function MarkdownImageFixture() {
  const [externalOpened, setExternalOpened] = useState(false);
  useLayoutEffect(() => {
    const open = window.open;
    window.open = (url, ...args) => {
      if (String(url) !== REMOTE) return open.call(window, url, ...args);
      setExternalOpened(true);
      return null;
    };
    return () => { window.open = open; };
  }, []);
  return <I18nProvider>
    <div style={{
      display: "grid", gridTemplateColumns: `repeat(3, ${MEDIA_FRAME.column}px)`, alignItems: "start",
      width: MEDIA_FRAME.width, padding: MEDIA_FRAME.padding, gap: MEDIA_FRAME.gap, fontSize: 16, lineHeight: "24px",
    }}>
      {markdownMediaStates.map((state) => <MediaCase key={state.id} state={state} externalOpened={externalOpened} />)}
    </div>
    <Tagger apply={tag} />
  </I18nProvider>;
}
