import { Image, signal, token, View } from "nsh";
import type { ImageAsset } from "nsh";
import { iconSpriteData } from "@/components/icon/sprite";

import { customColor, cx, tokenTextClass } from "./class-names";
import { icons } from "./icons";

export type SessionProjectMark =
  | { kind: "none" }
  | { kind: "chat" | "server" }
  | { kind: "project"; id: string; glyph: string; color?: string; image?: string; background?: string };

const assets: Readonly<Record<string, ImageAsset>> = icons;
const sprite: Readonly<Record<string, string>> = iconSpriteData;

function glyphSource(name: string) {
  if (Object.hasOwn(assets, name)) return assets[name];
  if (!Object.hasOwn(sprite, name)) return icons.folder;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${sprite[name]}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function MarkImage(props: {
  glyph: string;
  color?: string;
  image?: string;
  background?: string;
  testID?: string;
}) {
  const status = signal<"loading" | "ready" | "failed">("loading");
  const id = (suffix: string) => props.testID && `${props.testID}-${suffix}`;
  return (
    <View
      testID={props.testID}
      accessibilityElementsHidden
      class={`size-3.5 shrink-0 ${props.image ? "overflow-hidden rounded-[3px]" : ""}`}
      style={{ backgroundColor: props.image ? props.background : undefined }}
    >
      <View testID={props.image ? id("content") : undefined} class="relative size-full">
        <Image
          testID={id(props.glyph)}
          src={glyphSource(props.glyph)}
          class={cx("size-full tint-current", tokenTextClass(props.color))}
          style={{ tintColor: customColor(props.color), opacity: status() === "ready" ? 0 : 1 }}
        />
        {props.image && status() !== "failed" ? (
          <Image
            testID={id("photo")}
            src={props.image}
            class="absolute inset-0 size-full object-contain"
            onLoad={() => status.set("ready")}
            onError={() => status.set("failed")}
          />
        ) : null}
      </View>
    </View>
  );
}

export function SessionProjectIcon(props: { mark: SessionProjectMark; testID?: string }) {
  return () => {
    const mark = props.mark;
    if (mark.kind === "none") return null;
    if (mark.kind === "project") return <MarkImage {...mark} testID={props.testID} />;
    return (
      <MarkImage glyph={mark.kind === "chat" ? "chat-4" : "server"} color={token("muted-foreground")} testID={props.testID} />
    );
  };
}
