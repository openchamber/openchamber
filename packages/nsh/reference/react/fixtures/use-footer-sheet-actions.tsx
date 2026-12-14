import { useState } from "react";

import { Icon } from "@/components/icon/Icon";
import { useFooterSheetActions } from "@/components/chat/message/body/useFooterSheetActions";
import { MobileSheetRow } from "@/components/ui/MobileSheetList";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";

import { footerSheetColumns, footerSheetFixtureParams } from "../../../src/ui/use-footer-sheet-actions.states";

type Frame = (typeof footerSheetColumns)[number][number];

function ActionFrame({ frame }: { frame: Frame }) {
  const { id, width, direction, props } = frame;
  const [playing, setPlaying] = useState(props.playing ?? false);
  const [pinned, setPinned] = useState(props.pinned);
  const { t } = useI18n();
  const params = footerSheetFixtureParams(props, playing, pinned, (action) => {
    if (action.startsWith("tts:play:")) setPlaying(true);
    if (action === "tts:stop") setPlaying(false);
    if (action === "pin-context") setPinned(!pinned);
  }, t, <Icon name="apps-2-add" className="size-4" />);
  const entries = useFooterSheetActions(params);
  const actions = props.omitPointerRows ? entries.filter((entry) => !entry.onPointerRow) : entries;

  return (
    <div data-testid={id} dir={direction} style={{ width, minHeight: 1 }}>
      {actions.map((action) => (
        <MobileSheetRow
          key={action.id}
          data-testid={`${id}-${action.id}`}
          leading={<span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">{action.icon}</span>}
          disabled={action.disabled}
          onClick={action.onSelect}
        >
          {action.label}
        </MobileSheetRow>
      ))}
    </div>
  );
}

function ActionFrames() {
  const i18n = useI18n();
  return (
    <div className="flex w-fit items-start gap-3 bg-background p-4 text-foreground antialiased">
      {footerSheetColumns.map((column) => (
        <div key={column[0].id} className="flex flex-col items-start gap-3">
          {column.map((frame) => frame.direction === "rtl" ? (
            <I18nContext.Provider key={frame.id} value={{
              ...i18n,
              locale: "ar",
              direction: "rtl",
              t: (key, params) => formatMessage(arabic, key, params),
            }}>
              <ActionFrame frame={frame} />
            </I18nContext.Provider>
          ) : <ActionFrame key={frame.id} frame={frame} />)}
        </div>
      ))}
    </div>
  );
}

export function FooterSheetActionsFixture() {
  return (
    <I18nProvider>
      <ActionFrames />
    </I18nProvider>
  );
}
