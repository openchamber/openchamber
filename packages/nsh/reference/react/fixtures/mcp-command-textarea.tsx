import { useLayoutEffect, useRef, useState } from "react";

import { CommandTextarea } from "@/components/sections/mcp/McpCommandTextarea";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { mcpCommandTextareaStates } from "../../../src/ui/mcp-command-textarea.states";

function CommandTextareaFrame({ id, width, direction, props }: (typeof mcpCommandTextareaStates)[number]) {
  const { t } = useI18n();
  const [value, setValue] = useState(props.value);
  const frame = useRef<HTMLDivElement>(null);
  const [detectedUrl, setDetectedUrl] = useState("");

  useLayoutEffect(() => {
    const root = frame.current;
    if (!root) return;
    const initial = root.querySelector("details");
    if (initial) initial.open = props.open ?? false;

    const tag = (el: Element | null | undefined, name: string) => el?.setAttribute("data-testid", name);
    const apply = () => {
      const command = root.firstElementChild;
      tag(command, id);
      tag(command?.firstElementChild, `${id}-input`);
      tag(command?.querySelector("textarea"), `${id}-input-field`);
      tag(command?.querySelector('[role="separator"]'), `${id}-input-resize`);
      const details = root.querySelector("details");
      tag(details?.querySelector("summary"), `${id}-preview`);
      const args = details?.querySelector(".overlay-scrollbar-wrapper");
      if (!details?.open) {
        args?.removeAttribute("data-testid");
        args?.querySelectorAll("[data-testid]").forEach((node) => node.removeAttribute("data-testid"));
        return;
      }
      tag(args, `${id}-arguments`);
      args?.querySelectorAll("code > span").forEach((row, index) => {
        tag(row, `${id}-arg-${index}`);
        tag(row.firstElementChild, `${id}-arg-${index}-index`);
      });
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => observer.disconnect();
  }, [id, props.open]);

  return (
    <div ref={frame} data-testid={`${id}-frame`} data-detected-url={detectedUrl || undefined} dir={direction} style={{ width }}>
      <CommandTextarea
        value={value}
        onChange={setValue}
        onDetectUrl={props.detectUrl ? setDetectedUrl : undefined}
        preview={(count) => props.previewTemplate?.replace("{count}", String(count))
          ?? t("settings.mcp.page.connection.previewArgs", { count })}
      />
    </div>
  );
}

export function CommandTextareaFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mcpCommandTextareaStates.map((state) => <CommandTextareaFrame key={state.id} {...state} />)}
      </div>
    </I18nProvider>
  );
}
