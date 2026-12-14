import { useLayoutEffect, useRef, useState } from "react";

import { LargeTextPasteChoice } from "@/components/chat/composer/ui/LargeTextPasteChoice";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import { largeTextPasteChoiceLocale, largeTextPasteChoiceStates } from "../../../src/ui/large-text-paste-choice.states";
import type { LargeTextPasteChoiceState } from "../../../src/ui/large-text-paste-choice.states";

function ChoiceState({ id, width, direction, props }: LargeTextPasteChoiceState) {
  const frame = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState("");

  useLayoutEffect(() => {
    const group = frame.current?.querySelector('[role="group"]');
    group?.setAttribute("data-testid", id);
    ["attach", "divider", "inline"].forEach((part, index) => {
      group?.children[index]?.setAttribute("data-testid", `${id}-${part}`);
    });
  }, [id]);

  return (
    <div dir={direction} style={{ position: "relative", width, height: 64 }}>
      <div
        ref={frame}
        data-testid={`${id}-frame`}
        style={{ position: "absolute", insetInline: 0, top: props.expanded ? 0 : 48, height: 16 }}
      >
        {result ? (
          <div data-testid={`${id}-result-${result}`} style={{ position: "absolute", insetInlineStart: 0, top: 0, width: 4, height: 4 }} />
        ) : (
          <LargeTextPasteChoice
            {...props}
            onChoose={(action, explicit) => setResult(explicit ? action : "blur")}
            onTypeThrough={(text) => setResult(`typed-${text === " " ? "space" : text}`)}
          />
        )}
      </div>
    </div>
  );
}

function States() {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {largeTextPasteChoiceStates.map((state) => <ChoiceState key={state.id} {...state} />)}
      <button
        type="button"
        data-testid="large-text-paste-choice-outside"
        aria-label={t("chat.chatInput.placeholder.chatCompact")}
        className="h-6 w-24 rounded bg-muted focus:bg-interactive-selection"
        onClick={(event) => event.currentTarget.focus()}
      />
    </div>
  );
}

export function LargeTextPasteChoiceFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: largeTextPasteChoiceLocale, dictionary: dict });
  }, []);

  return locale === largeTextPasteChoiceLocale ? <I18nProvider><States /></I18nProvider> : null;
}
