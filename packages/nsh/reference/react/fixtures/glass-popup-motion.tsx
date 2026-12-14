import { useState } from "react";
import { AnimatePresence } from "motion/react";

import { GlassPopupMotion } from "@/components/chat/composer/ui/GlassPopupMotion";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  GLASS_POPUP_RTL_SAMPLE,
  GLASS_POPUP_TEXT,
  glassPopupMotionStates,
  type GlassPopupMotionState,
} from "../../../src/ui/glass-popup-motion.states";

const CONTROL = "h-7 w-full flex items-center rounded-md px-2 text-[14px] leading-5 text-foreground enabled:hover:bg-interactive-hover enabled:active:bg-interactive-active";

function MotionFrame({ id, width, direction, pace, interactive, open: initialOpen, content }: GlassPopupMotionState) {
  const { t } = useI18n();
  const [open, setOpen] = useState(initialOpen === true);
  const [exited, setExited] = useState(!open);
  const label = content === "rtl" ? GLASS_POPUP_RTL_SAMPLE : t(content === "long" ? GLASS_POPUP_TEXT.long : GLASS_POPUP_TEXT.title);

  return (
    <div data-testid={`${id}-frame`} dir={direction} className="relative flex flex-col gap-1" style={{ width }}>
      {interactive && (
        <button
          type="button"
          data-testid={`${id}-toggle`}
          aria-expanded={open}
          className={CONTROL}
          onClick={() => {
            setExited(false);
            setOpen(!open);
          }}
        >
          {t(GLASS_POPUP_TEXT.title)}
        </button>
      )}
      {interactive && exited && <div data-testid={`${id}-exited`} className="absolute end-0 top-0 size-px" />}
      <AnimatePresence onExitComplete={() => setExited(true)}>
        {open && (
          <GlassPopupMotion key={id} pace={pace} className="w-full origin-bottom" data-testid={id}>
            {content !== "empty" && (
              <div data-testid={`${id}-glass`} className="flex w-full flex-col gap-1 rounded-xl bg-muted py-2 ps-3 pe-2">
                <div data-testid={`${id}-label`} className="text-start text-[14px] leading-5">{label}</div>
                {interactive && (
                  <>
                    <button type="button" data-testid={`${id}-close`} className={CONTROL} onClick={() => setOpen(false)}>
                      {t(GLASS_POPUP_TEXT.close)}
                    </button>
                    <button type="button" data-testid={`${id}-disabled`} className={CONTROL} disabled>
                      {t(GLASS_POPUP_TEXT.disabled)}
                    </button>
                  </>
                )}
              </div>
            )}
          </GlassPopupMotion>
        )}
      </AnimatePresence>
    </div>
  );
}

export function GlassPopupMotionFixture() {
  return (
    <I18nProvider>
      <div className="flex w-max flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
        {glassPopupMotionStates.map((state) => <MotionFrame key={state.id} {...state} />)}
      </div>
    </I18nProvider>
  );
}
