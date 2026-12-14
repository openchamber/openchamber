import { useEffect } from "react";

import {
  FileTreeChevron,
  FileTreeFileMarkers,
  FileTreeFolderBadge,
  FileTreeIndentGuides,
  FileTreeRowEnd,
  FileTreeStatusLetter,
} from "@/components/views/files/FileTreeRowParts";
import { fileTreeRowPaddingLeft } from "@/components/views/files/fileTreeRow";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { fileTreeRowPartsStates, statusLabelKey } from "../../../src/ui/file-tree-row-parts.states";
import { Tag, Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, end } of fileTreeRowPartsStates) {
    const row = root.querySelector(`[data-testid="${id}"]`);
    row?.querySelectorAll(":scope > span[aria-hidden]").forEach((guide, level) => {
      guide.setAttribute("data-testid", `${id}-guide-${level}`);
    });

    const lane = row?.querySelector(`[data-testid="${id}-end"]`);
    if (end.kind === "markers") {
      lane?.querySelector(":scope > span[aria-hidden]")?.setAttribute("data-testid", `${id}-markers-dot`);
      lane?.querySelector(":scope > span[aria-label]")?.setAttribute("data-testid", `${id}-markers-status`);
    } else if (end.kind === "badge") {
      const badge = lane?.querySelector(`[data-testid="${id}-badge"]`);
      const [first, second] = badge?.children ?? [];
      if (end.modified > 0) first?.setAttribute("data-testid", `${id}-badge-modified`);
      if (end.added > 0) (end.modified > 0 ? second : first)?.setAttribute("data-testid", `${id}-badge-added`);
    }
  }
}

function Rows() {
  const { t } = useI18n();
  return (
    <div dir="ltr" className="flex w-max flex-col items-start gap-3 bg-background p-4 text-foreground">
      {fileTreeRowPartsStates.map(({ id, width, direction, depth, name, expanded, selected, end }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <div
            data-testid={id}
            className={`relative flex h-7 items-center gap-1.5 rounded-md ${selected ? "bg-interactive-selection text-interactive-selection-foreground [--oc-file-tree-row-fill:var(--interactive-selection)]" : "text-foreground"}`}
            style={{ paddingInlineStart: fileTreeRowPaddingLeft(depth) }}
          >
            <FileTreeIndentGuides depth={depth} />
            {expanded !== undefined && <Tag id={`${id}-chevron`}><FileTreeChevron expanded={expanded} /></Tag>}
            <span data-testid={`${id}-name`} className="oc-file-tree-row-name typography-meta">{name}</span>
            <Tag id={`${id}-end`}>
              <FileTreeRowEnd className="pe-2">
                {end.kind === "markers" && <FileTreeFileMarkers isOpen={end.isOpen} status={end.status} />}
                {end.kind === "badge" && <Tag id={`${id}-badge`}><FileTreeFolderBadge badge={end} /></Tag>}
                {end.kind === "status" && (
                  <Tag id={`${id}-status`}>
                    <FileTreeStatusLetter code={end.code} color={end.color} label={t(statusLabelKey)} />
                  </Tag>
                )}
              </FileTreeRowEnd>
            </Tag>
          </div>
        </div>
      ))}
    </div>
  );
}

export function FileTreeRowPartsFixture() {
  useEffect(() => {
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
  }, []);
  return <I18nProvider><Rows /><Tagger apply={tag} /></I18nProvider>;
}
