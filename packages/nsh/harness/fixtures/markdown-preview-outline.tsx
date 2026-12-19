import { host, signal, View } from "nsh";
import type { ViewRef } from "nsh";

import { label, locale, showLocale, t } from "../../src/lib/i18n";
import { MarkdownPreviewOutline } from "../../src/ui/markdown-preview-outline";
import { lateOutlineHeadings, markdownPreviewOutlineStates } from "../../src/ui/markdown-preview-outline.states";
import type { MarkdownPreviewOutlineState } from "../../src/ui/markdown-preview-outline.states";
import { probe } from "../probe";

function Frame({ id, width, height, direction, props }: MarkdownPreviewOutlineState) {
  const interactive = id === "markdown-preview-outline-open";
  const late = id === "markdown-preview-outline-late";
  const open = signal(props.open);
  const headings = signal(props.headings);
  let dismiss: (() => void) | undefined;
  let preview: ViewRef | undefined;

  return (
    <View testID={`${id}-frame`} class="relative" style={{ width, height, direction }}>
      {interactive ? (
        <View
          ref={(ref) => { preview = ref; }}
          class="absolute start-0 top-0 size-px"
          focusable
          onFocus={probe(`${id}:previewFocused`)}
        />
      ) : null}
      <MarkdownPreviewOutline
        testID={id}
        open={open()}
        headings={headings()}
        subscribeOutsidePointerDown={interactive ? (listener) => {
          dismiss = listener;
          return () => { dismiss = undefined; };
        } : undefined}
        onOpenChange={(next) => {
          probe(`${id}:onOpenChange:${next}`)();
          if (interactive) open.set(next);
        }}
        onFocusContainer={() => {
          probe(`${id}:focusContainer`)();
          preview?.focus();
        }}
        onSelectHeading={(heading, index) => probe(`${id}:select:${JSON.stringify([heading, index])}`)()}
      />
      {interactive ? (
        <>
          <View
            testID={`${id}-toggle`}
            class="absolute bottom-0 end-0 h-6 w-8"
            role="button"
            accessibilityLabel={t("filesView.preview.outline.label")}
            accessibilityState={{ pressed: open() }}
            onFocus={probe(`${id}:toggleFocused`)}
            onPress={() => open.set(!open())}
          />
          <View
            testID={`${id}-outside`}
            class="absolute bottom-8 end-0 h-6 w-8"
            role="button"
            accessibilityLabel={t("gitView.common.close")}
            onPressDown={() => dismiss?.()}
            onPress={probe(`${id}:outsidePressed`)}
          />
        </>
      ) : null}
      {late ? (
        <View
          testID={`${id}-arrive`}
          class="absolute bottom-0 start-0 h-6 w-8"
          role="button"
          accessibilityLabel={t("filesView.tree.actions.refreshTitle")}
          onPress={() => headings.set(lateOutlineHeadings)}
        />
      ) : null}
      {direction === "rtl" ? (
        <View
          testID={`${id}-locale-${locale()}`}
          class="absolute bottom-0 end-0 h-6 w-8"
          role="button"
          accessibilityLabel={label("he")}
          onPress={() => void showLocale("he")}
        />
      ) : null}
    </View>
  );
}

export function MarkdownPreviewOutlineFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {markdownPreviewOutlineStates.filter(state => !host.params.state || state.id === host.params.state).map((state) => <Frame {...state} />)}
    </View>
  );
}
