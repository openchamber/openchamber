import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { FileTreeErrorRow } from "@/components/layout/sidebarFilesTree/FileTreeErrorRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";

import { fileTreeErrorRowLocale, fileTreeErrorRowMessageKey, fileTreeErrorRowStates } from "../../../src/ui/file-tree-error-row.states";
import { Tag, Tagger } from "./tag";

function tagRetryButtons(root: HTMLElement) {
  for (const { id } of fileTreeErrorRowStates) {
    root.querySelector(`[data-testid="${id}"] button`)?.setAttribute("data-testid", `${id}-retry`);
  }
}

function Rows() {
  const { t } = useI18n();
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const tagTooltip = () => {
      const trigger = root.querySelector<HTMLButtonElement>('button[data-popup-open][data-testid$="-retry"]');
      const popup = root.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]:not([data-testid])');
      if (!trigger?.dataset.testid || !popup) return;
      popup.dataset.testid = `${trigger.dataset.testid.slice(0, -"-retry".length)}-tooltip`;
      popup.dir = "rtl";
    };
    const observer = new MutationObserver(tagTooltip);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    tagTooltip();
    return () => observer.disconnect();
  }, []);

  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={150}>
      <Tagger apply={tagRetryButtons} />
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 16px 16px" }}>
        {fileTreeErrorRowStates.map(({ id, width, viewportWidth, direction, depth, directory, message }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ containerType: "inline-size", width }}>
            <div style={{ width: viewportWidth ? 480 : "100%" }}>
              <Tag id={id}>
                <FileTreeErrorRow
                  depth={depth}
                  directory={directory}
                  message={message === fileTreeErrorRowMessageKey ? t(message) : message}
                  onRefresh={() => undefined}
                />
              </Tag>
            </div>
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}

export function FileTreeErrorRowFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const direction = document.body.style.direction;
    document.body.style.direction = "ltr";
    useI18nStore.setState({ locale: fileTreeErrorRowLocale, dictionary: dict, loadingLocale: null });
    setReady(true);
    return () => {
      document.body.style.direction = direction;
    };
  }, []);

  return (
    <I18nProvider>
      {ready ? (
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <Rows />
          </Popover.Portal>
        </Popover.Root>
      ) : null}
    </I18nProvider>
  );
}
