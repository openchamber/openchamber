import { DraftProjectName } from "@/components/chat/DraftProjectName";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { draftProjectNameStates } from "../../../src/ui/draft-project-name.states";
import { Tag } from "./tag";

function DraftProjectNameCases() {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 20, padding: 16 }}>
      {draftProjectNameStates.map(({ id, width, direction, props, heading }) => {
        const title = heading ? (direction === "rtl" ? arabic[heading] : t(heading)) : undefined;
        const [prefix, suffix] = title?.split("{project}") ?? [];
        const composerTitle = heading === "chat.emptyState.leadDraftTitleWithProject";
        return (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} className="flex min-h-9 items-start whitespace-pre-wrap text-[30px] leading-[36px] tracking-tight">
              {prefix ? <span data-testid={`${id}-prefix`}>{prefix}</span> : null}
              <Tag id={`${id}-name`}>
                <DraftProjectName {...props} trailingText={composerTitle ? undefined : suffix ?? props.trailingText} />
              </Tag>
              {composerTitle ? <span data-testid={`${id}-suffix`}>{suffix}</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function DraftProjectNameFixture() {
  return (
    <I18nProvider>
      <DraftProjectNameCases />
    </I18nProvider>
  );
}
