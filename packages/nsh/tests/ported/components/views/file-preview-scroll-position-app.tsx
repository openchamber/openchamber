import { mount, signal, Text, View } from "nsh";

import { useFilePreviewScrollPosition } from "../../../../src/ported/components/views/useFilePreviewScrollPosition";
import type { PreviewAnchor, PreviewScroller } from "../../../../src/ported/components/views/useFilePreviewScrollPosition";
import { useHook } from "../../../../src/state/hooks/use-hook";

function PreviewTest() {
  const key = signal<string | null>("runtime-a:file-a:code");
  const offset = signal({ top: 0, left: 0 });
  let limit = 2000;
  let anchor: PreviewAnchor | undefined;
  let anchorTop: number | null = null;
  const scroller: PreviewScroller = {
    readPosition: () => ({ ...offset(), anchor }),
    scrollTo: (top, left) => { offset.set({ top: Math.min(top, limit), left }); },
    readAnchorTop: () => anchorTop,
  };
  const preview = useHook(() => useFilePreviewScrollPosition(key()));
  preview().setScroller(scroller);
  const scroll = (top: number, left = 0) => {
    scroller.scrollTo(top, left);
    preview().remember();
  };
  const keys = [
    "runtime-a:file-a:code", "runtime-a:file-b:code", "runtime-b:file-a:code",
    "runtime-a:file-a:markdown", "runtime-a:file-a:code:fullscreen",
  ];
  const commands = [
    ...keys.map((positionKey, index) => [`position-${index}`, () => key.set(positionKey)] as const),
    ...keys.map((_positionKey, index) => [`save-${index}`, () => scroll((index + 1) * 150, (index + 1) * 20)] as const),
    ["leave", () => key.set(null)],
    ["clamp", () => { limit = 100; scroll(0); }],
    ["grow", () => { limit = 2000; preview().restore(); }],
    ["late", () => { preview().restore(); key.set(keys[1]); }],
    ["user", () => { preview().cancelRestoration(); scroll(80); }],
    ["line", () => { anchor = { kind: "line", index: 51, offset: 8 }; anchorTop = 1008; scroll(1000); }],
    ["block", () => { anchor = { kind: "block", index: 6, offset: -30 }; anchorTop = 1100; scroll(1130); }],
    ["move-line", () => { anchorTop = 1508; preview().restore(); }],
    ["move-block", () => { anchorTop = 340; preview().restore(); }],
    ["hide-anchor", () => { anchorTop = null; }],
  ] as const;

  return (
    <View>
      <Text>{`${offset().top}:${offset().left}`}</Text>
      {commands.map(([id, activate]) => <View role="button" testID={id} onPress={activate}><Text>{id}</Text></View>)}
    </View>
  );
}

mount(PreviewTest);
