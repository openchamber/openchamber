import { createAnimatedValue, createMotion, Image, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { icons } from "../../src/ui/icons";
import { PAGE_STYLE_MOTION_MS, pageStyleClasses, pageStyleDirections, pageStyleTexts } from "../../src/ui/page-styles.states";
import { probe } from "../probe";

const id = (name: string) => `page-styles-${name}`;
const { box: BOX, line: LINE, dot: DOT, disabled: DISABLED, dark: DARK, fades: FADES, stillWhenReduced: STILL, faded: FADED, shown: SHOWN, stage: STAGE, chip: CHIP } = pageStyleClasses;

function Sides() {
  return (
    <View class="items-start">
      {pageStyleDirections.map((direction) => (
        <View testID={id(`sides-${direction}`)} class={`relative ${BOX}`} style={{ direction, height: 60, paddingStart: 24, paddingEnd: 4 }}>
          <View testID={id(`padded-${direction}`)} class={DOT} />
          <View testID={id(`margin-${direction}`)} class={DOT} style={{ marginStart: 16, marginTop: 2 }} />
          <View testID={id(`start-${direction}`)} class={`absolute ${DOT}`} style={{ start: 6, bottom: 4 }} />
          <View testID={id(`end-${direction}`)} class={`absolute ${DOT}`} style={{ end: 6, bottom: 4 }} />
          <View testID={id(`rule-${direction}`)} class="h-3 w-10 border-primary" style={{ borderStartWidth: 5, borderBottomStartRadius: 3 }}>
            <View testID={id(`ruled-${direction}`)} class={DOT} />
          </View>
        </View>
      ))}
    </View>
  );
}

function Lines() {
  return (
    <View class="gap-1">
      <Text testID={id("auto-latin")} class={`${BOX} ${LINE} text-start`} style={{ writingDirection: "auto" }}>{pageStyleTexts.latin}</Text>
      <Text testID={id("auto-arabic")} class={`${BOX} ${LINE} text-start`} style={{ writingDirection: "auto" }}>{pageStyleTexts.arabic}</Text>
      <Text testID={id("ltr-end")} class={`${BOX} ${LINE} text-end`} style={{ direction: "ltr", writingDirection: "ltr" }}>{pageStyleTexts.latin}</Text>
      <Text testID={id("one-line")} class={`${BOX} ${LINE}`} style={{ numberOfLines: 1 }}>{pageStyleTexts.long}</Text>
      <Text testID={id("two-lines")} class={`${BOX} ${LINE}`} style={{ numberOfLines: 2 }}>{pageStyleTexts.long}</Text>
      <Text testID={id("every-line")} class={`${BOX} ${LINE}`} style={{ numberOfLines: 0 }}>{pageStyleTexts.long}</Text>
      <Text testID={id("cut-start")} class={`${BOX} ${LINE} truncate`} style={{ writingDirection: "auto", textOverflow: "ellipsis-start", textAlign: "left" }}>{pageStyleTexts.path}</Text>
    </View>
  );
}

function Numbers() {
  return (
    <View class="gap-1">
      <View testID={id("padding")} class="self-start bg-muted" style={{ padding: 2, paddingHorizontal: 12, paddingLeft: 30 }}>
        <View testID={id("padding-inner")} class={DOT} />
      </View>
      <View testID={id("grid")} class="grid bg-muted" style={{ width: 200, gridTemplateColumns: "60px 1fr 1fr", gap: 4 }}>
        <View testID={id("grid-first")} class="h-3 bg-primary" />
        <View testID={id("grid-wide")} class="h-3 bg-primary" style={{ gridColumn: "span 2" }} />
      </View>
      <View testID={id("ratio")} class="bg-muted" style={{ width: 90, aspectRatio: 3, minHeight: 0 }} />
      <View class="flex-row bg-muted" style={{ width: 200, height: 12 }}>
        <View testID={id("flex-one")} class="bg-primary" style={{ flex: 1 }} />
        <View testID={id("flex-three")} class="bg-secondary" style={{ flexGrow: 3, flexBasis: 0 }} />
      </View>
    </View>
  );
}

function States() {
  return (
    <View class="flex-row gap-2">
      <View testID={id("disabled")} role="button" disabled class={DISABLED} />
      <View testID={id("aria-disabled")} role="button" accessibilityState={{ disabled: true }} class={DISABLED} />
      <View testID={id("dark")} class={DARK} />
      <Image testID={id("tint")} src={icons["loader-4"]} class="size-6 tint-current" style={{ tintColor: "#ff0000" }} />
      <Image testID={id("tint-bar")} src={pageStyleTexts.bar} class="size-6" style={{ tintColor: "#ff0000" }} />
      <View testID={id("shadow")} class="size-6 bg-background" style={{ boxShadow: "0 2px 6px rgba(0,0,0,0.5)" }} />
      <View testID={id("gradient")} class="size-6" style={{ backgroundImage: "linear-gradient(to right, #ff0000, #0000ff)" }} />
      <View testID={id("blur")} class="size-6 bg-primary" style={{ filter: "blur(2px)" }} />
      <View testID={id("corner")} class="size-6 rounded-[8px] corner-squircle bg-primary" />
    </View>
  );
}

function Paint() {
  return (
    <View class="flex-row gap-2">
      <View testID={id("mask")} class="size-6 bg-primary" style={{ maskImage: "linear-gradient(to right, #000, transparent)" }} />
      <View testID={id("faint")} class="size-6 bg-primary" style={{ opacity: 0.4 }} />
      <View testID={id("round")} class="size-6 bg-primary" style={{ borderRadius: 10, borderTopLeftRadius: 0 }} />
      <View testID={id("lines")} class="size-6 border-primary" style={{ borderWidth: 1, borderBottomWidth: 4, borderStyle: "dashed" }} />
      <View testID={id("left-line")} class="size-6" style={{ borderLeftWidth: 3, borderLeftColor: "#ff0000", backgroundColor: "#00ff00" }} />
      <View testID={id("blend")} class="size-6" style={{ backgroundColor: "#808080", mixBlendMode: "screen" }} />
      <Text testID={id("type")} style={{ fontSize: 13, lineHeight: 24, letterSpacing: 1, fontWeight: 600, fontStyle: "italic", textDecorationLine: "underline", fontVariant: ["tabular-nums"] }}>{pageStyleTexts.latin}</Text>
    </View>
  );
}

function Inline() {
  return (
    <View class="gap-1">
      <Text testID={id("sentence")} class={`${BOX} ${LINE}`}>
        {pageStyleTexts.latin} <View testID={id("chip")} class={CHIP} style={{ verticalAlign: "middle", marginVertical: -2 }} /> {pageStyleTexts.latin}
      </Text>
      <View testID={id("listed")} class="w-6 h-6 bg-muted" classList={{ "h-3": true, "bg-primary": false }} />
      <Image testID={id("fitted")} src={pageStyleTexts.bar} class="h-3 w-10" style={{ objectFit: "contain", cursor: "pointer" }} />
    </View>
  );
}

function Easings() {
  const wide = signal(false);
  const tall = signal(false);
  const moved = signal(false);
  let eased: ViewRef | undefined;
  let curved: ViewRef | undefined;
  let shifted: ViewRef | undefined;
  return (
    <View class={STAGE}>
      <View class="flex-row gap-1">
        <View testID={id("ease")} role="button" class="size-6 bg-muted" onPress={() => { eased?.animateLayout({ type: "easeOut", duration: PAGE_STYLE_MOTION_MS }); wide.set(!wide()); }} />
        <View testID={id("curve")} role="button" class="size-6 bg-muted" onPress={() => { curved?.animateLayout({ type: "bezier", bezier: [0.22, 1, 0.36, 1], duration: PAGE_STYLE_MOTION_MS }); tall.set(!tall()); }} />
        <View testID={id("shift")} role="button" class="size-6 bg-muted" onPress={() => { shifted?.animateLayout({ type: "linear", duration: PAGE_STYLE_MOTION_MS }); moved.set(!moved()); }} />
      </View>
      <View ref={(ref: ViewRef) => (eased = ref)} testID={id("eased")} class="h-3 bg-primary" style={{ width: wide() ? 160 : 40 }} />
      <View ref={(ref: ViewRef) => (shifted = ref)} testID={id("shifted")} class={DOT} style={{ marginLeft: moved() ? 60 : 0 }} />
      <View ref={(ref: ViewRef) => (curved = ref)} testID={id("curved")} class="w-10 bg-primary" style={{ height: tall() ? 40 : 12 }} />
    </View>
  );
}

function Places() {
  return (
    <View class="h-10 flex-row gap-4 pt-3 ps-3">
      <View testID={id("transform")} class={DOT} style={{ transform: [{ translateX: 4 }, { rotate: "90deg" }, { scale: 1.5 }] }} />
      <View testID={id("translate")} class={DOT} style={{ translate: [0, 5] }} />
      <View testID={id("rotate")} class={DOT} style={{ rotate: 45 }} />
      <View testID={id("scale")} class={DOT} style={{ scale: 0.5 }} />
      <View testID={id("hidden")} class={DOT} style={{ visibility: "hidden" }} />
      <View class="relative size-6">
        <View testID={id("under")} class="absolute inset-0 bg-muted" onPress={probe("under")} />
        <View testID={id("through")} class="absolute inset-y-0 start-0 w-6" style={{ pointerEvents: "box-none" }}>
          <View testID={id("touched")} class={DOT} onPress={probe("touched")} />
        </View>
      </View>
      <View class="relative size-6 z-0">
        <View testID={id("shown-page")} class="absolute inset-0 bg-muted" onPress={probe("shown-page")} />
        <View testID={id("hidden-page")} style={{ pointerEvents: "none" }} class="absolute inset-0" onPress={probe("hidden-page")} />
      </View>
    </View>
  );
}

function Motion() {
  const wide = signal(false);
  const tall = signal(false);
  const faded = signal(false);
  const sprung = signal(false);
  const value = createMotion();
  const opacity = createAnimatedValue(1);
  let glide: ViewRef | undefined;
  let growth: ViewRef | undefined;
  const move = () => {
    glide?.animateLayout({ type: "spring", springDamping: 1, duration: PAGE_STYLE_MOTION_MS });
    wide.set(!wide());
    tall.set(!tall());
    growth?.animateLayout({ type: "spring", springDamping: 1, duration: PAGE_STYLE_MOTION_MS });
    faded.set(!faded());
    sprung.set(!sprung());
    void value.translateX.timing(wide() ? 60 : 0, { duration: PAGE_STYLE_MOTION_MS, easing: "easeOut" });
    void opacity.timing(wide() ? 0.25 : 1, { duration: PAGE_STYLE_MOTION_MS, easing: "linear" });
  };
  return (
    <View testID={id("motion")} class={STAGE}>
      <View testID={id("move")} role="button" class={`${BOX} h-6`} onPress={move} />
      <View class="flex-row">
        <View ref={(ref: ViewRef) => (glide = ref)} testID={id("glide")} class="h-3 bg-primary" style={{ width: wide() ? 160 : 40 }} />
        <View testID={id("pushed")} class={DOT} />
      </View>
      <View ref={(ref: ViewRef) => (growth = ref)} testID={id("growth")} class="w-10 bg-primary" style={{ height: tall() ? 40 : 12 }} />
      <View testID={id("transition")} class={`${FADES} ${faded() ? FADED : SHOWN}`} />
      <View testID={id("spring")} class={DOT} style={{ transitionProperty: "transform", transitionTimingFunction: "spring(400, 40)", transform: [{ translateX: sprung() ? 60 : 0 }] }} />
      <View testID={id("animated")} class={DOT} style={{ transform: value.transform }} />
      <View testID={id("animated-fade")} class={DOT} style={{ opacity }} />
      <View testID={id("reduced")} class={`${FADES} ${STILL} ${faded() ? FADED : SHOWN}`} />
    </View>
  );
}

export function PageStylesFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      <Sides />
      <Lines />
      <Numbers />
      <States />
      <Paint />
      <Places />
      <Motion />
      <Inline />
      <Easings />
    </View>
  );
}
