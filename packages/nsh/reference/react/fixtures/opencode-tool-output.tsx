import { useLayoutEffect, useState } from "react";

import { OpencodeToolOutput } from "@/components/chat/message/parts/OpencodeToolOutput";
import { QuietAction } from "@/components/chat/message/parts/ToolResultParts";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { opencodeToolOutputStates } from "../../../src/ui/opencode-tool-output.states";
import type { OpencodeToolOutputState } from "../../../src/ui/opencode-tool-output.states";
import { Tag, Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, result } of opencodeToolOutputStates) {
    const body = root.querySelector(`[data-testid="${id}"]`);
    body?.querySelectorAll("li").forEach((row, index) => row.setAttribute("data-testid", `${id}-row-${index}`));
    if (result.tool === "read_mcp_resource") {
      body?.querySelectorAll(":scope > div.typography-meta").forEach((content, index) => {
        content.setAttribute("data-testid", `${id}-content-${index}`);
      });
    }
  }
}

function OutputFrame({ id, width, direction, result, raw, output }: OpencodeToolOutputState) {
  const { t } = useI18n();
  const [showingRaw, setShowingRaw] = useState(false);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <div data-testid={id}>
        <OpencodeToolOutput
          result={result}
          rawToggle={raw ? (
            <div className="flex flex-col items-start">
              <Tag id={`${id}-raw`}>
                <QuietAction icon="code-box"
                  label={t(showingRaw ? "chat.toolPart.openchamber.raw.hide" : "chat.toolPart.openchamber.raw.show")}
                  onClick={() => setShowingRaw(!showingRaw)} />
              </Tag>
              {showingRaw ? <div data-testid={`${id}-answer`} className="typography-meta">{output}</div> : null}
            </div>
          ) : null}
        />
      </div>
    </div>
  );
}

function Frames() {
  const { locale, setLocale, t } = useI18n();
  useLayoutEffect(() => {
    const preference = useUIStore.getState().timeFormatPreference;
    const open = window.open;
    window.open = () => null;
    useUIStore.setState({ timeFormatPreference: "auto" });
    return () => {
      window.open = open;
      useUIStore.setState({ timeFormatPreference: preference });
    };
  }, []);

  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <Tagger apply={tag} />
      <Tag id="opencode-tool-output-language">
        <QuietAction label={t("common.language.ukrainian")} onClick={() => void setLocale("uk")} />
      </Tag>
      {locale === "uk" ? <div data-testid="opencode-tool-output-translated" /> : null}
      {opencodeToolOutputStates.map((state) => <OutputFrame key={state.id} {...state} />)}
    </div>
  );
}

export function OpencodeToolOutputFixture() {
  return <I18nProvider><Frames /></I18nProvider>;
}
