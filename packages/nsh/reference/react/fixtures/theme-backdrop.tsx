import { ThemeBackdrop } from "@/components/layout/ThemeBackdrop";
import { getDefaultTheme } from "@/lib/theme/themes";
import { themeLookCss } from "@/lib/theme/themeLook";

import { themeBackdropFrameHeight, themeBackdropStates } from "../../../src/ui/theme-backdrop.states";
import pictureUrl from "../../../units/theme-backdrop/fixture-background.svg?url";
import { Tag } from "./tag";

const pictureStyle: React.CSSProperties & Record<"--theme-background-image", string> = {
  "--theme-background-image": `url("${pictureUrl}")`,
};

export function ThemeBackdropFixture() {
  const params = new URLSearchParams(location.search);
  const theme = getDefaultTheme(params.get("scheme") === "dark");
  const pointer = params.get("case") === "theme-backdrop-pointer";
  const states = pointer ? themeBackdropStates.filter(({ id }) => id === "theme-backdrop-cover") : themeBackdropStates;
  return (
    <div className="flex w-screen flex-col gap-3">
      {states.map(({ id, width, direction, background }) => (
        <div key={id} dir={direction} data-backdrop-look={id} className="flex flex-col items-end" style={pictureStyle}>
          {background ? (
            <style>{themeLookCss({
              ...theme,
              background: { ...background, image: background.picture ? pictureUrl : undefined },
            }, () => "").replaceAll(":root", `[data-backdrop-look="${id}"]`)}</style>
          ) : null}
          <div
            className="relative"
            data-testid={`${id}-frame`}
            style={{ width, height: themeBackdropFrameHeight }}
          >
            {pointer ? <button className="absolute inset-0" type="button" aria-label="Workspace control" data-testid="theme-backdrop-covered-control" /> : null}
            <Tag id={id}><ThemeBackdrop /></Tag>
          </div>
        </div>
      ))}
    </div>
  );
}
