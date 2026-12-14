import { useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { CrossfadeZoneHeader, CrossfadeZoneHeaders } from "@/components/session/sidebar/projects/CrossfadeZoneHeaders";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { crossfadeZoneHeadersColumns, ZONE_ROW_HEIGHT, ZONE_TAIL_HEIGHT } from "../../../src/ui/crossfade-zone-headers.states";
import type { CrossfadeZoneHeadersState } from "../../../src/ui/crossfade-zone-headers.states";

function Zones({ state, scrollRef }: { state: CrossfadeZoneHeadersState; scrollRef: RefObject<HTMLDivElement | null> }) {
  const { id, height, scrollOffset, zones, interactive, virtualStarts, leadingSpace } = state;
  const { t } = useI18n();
  const [activation, setActivation] = useState<string | null>(null);
  const rowsHeight = zones.reduce((end, { rows }, index) =>
    (virtualStarts?.[index] ?? end) + (1 + rows.length) * ZONE_ROW_HEIGHT, leadingSpace ?? 0);

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollOffset;
  }, [scrollRef, scrollOffset]);

  return (
    <div ref={scrollRef} data-testid={id} className="w-full overflow-y-auto bg-sidebar [scrollbar-width:none]" style={{ height }}>
      <div className="relative" style={{ height: Math.max(height, rowsHeight + ZONE_TAIL_HEIGHT) }}>
        {leadingSpace ? <div style={{ height: leadingSpace }} /> : null}
        {zones.map((zone, index) => {
          const headerID = `${id}-header-${index}`;
          const start = virtualStarts?.[index];
          const label = zone.headerKey ? t(zone.headerKey) : zone.header;
          const labelClass = "min-w-0 flex-1 truncate text-[13px] font-medium leading-[20px] text-foreground";
          return (
            <div
              key={headerID}
              data-sidebar-virtual-start={start}
              style={start === undefined ? undefined : { position: "absolute", top: 0, width: "100%", transform: `translateY(${start}px)` }}
            >
              <CrossfadeZoneHeader data-testid={headerID} className="flex h-7 items-center bg-sidebar px-2">
                {!interactive ? (
                  <span data-testid={`${headerID}-label`} className={labelClass}>{label}</span>
                ) : (
                  <button
                    type="button"
                    data-testid={`${headerID}-button`}
                    disabled={index === 1}
                    className="flex h-5 items-center px-1 text-[13px] font-medium leading-[20px] text-foreground focus-visible:bg-interactive-hover"
                    onClick={() => setActivation(label)}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowDown" || index !== 0 || !scrollRef.current) return;
                      event.preventDefault();
                      scrollRef.current.scrollTop = virtualStarts?.[1] ?? 0;
                    }}
                  >
                    {label}
                  </button>
                )}
              </CrossfadeZoneHeader>
              {zone.rows.map((row, rowIndex) => (
                <div key={row} data-testid={`${id}-row-${index}-${rowIndex}`} className="flex h-7 items-center px-2">
                  <span className="min-w-0 flex-1 truncate text-[13px] leading-[20px] text-muted-foreground">
                    {interactive && index === 1 && rowIndex === 0 ? activation ?? row : row}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ZoneScroller({ state }: { state: CrossfadeZoneHeadersState }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const unattachedRef = useRef<HTMLDivElement>(null);
  const content = <Zones state={state} scrollRef={scrollRef} />;
  if (state.mode === "standalone") return content;
  return (
    <CrossfadeZoneHeaders {...state.props} scrollRef={state.mode === "no-scroll-ref" ? unattachedRef : scrollRef}>
      {content}
    </CrossfadeZoneHeaders>
  );
}

export function CrossfadeZoneHeadersFixture() {
  return (
    <I18nProvider>
      <div className="flex w-fit items-start gap-3 bg-background p-4 text-foreground">
        {crossfadeZoneHeadersColumns.map((column) => (
          <div key={column[0].id} className="flex flex-col items-start gap-3">
            {column.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                <ZoneScroller state={state} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
