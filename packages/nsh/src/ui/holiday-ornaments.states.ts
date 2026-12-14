import type { HolidayOrnament } from "./holiday-ornaments";

const colorPeriods = [
  ["heart", 4],
  ["clover", 4],
  ["lantern", 1],
  ["envelope", 1],
  ["crescent", 1],
  ["fanous", 3],
  ["goldStar", 1],
  ["tree", 1],
  ["bauble", 5],
  ["gift", 4],
  ["dreidel", 1],
  ["uaFlag", 1],
  ["sunflower", 1],
  ["uaStar", 2],
  ["usFlag", 1],
  ["usStar", 3],
  ["turkey", 1],
  ["pie", 1],
  ["mapleLeaf", 4],
  ["flower", 5],
  ["sunglasses", 1],
  ["beachUmbrella", 1],
  ["cocktail", 1],
  ["book", 4],
  ["rainUmbrella", 4],
  ["snowflake", 4],
] as const satisfies readonly (readonly [HolidayOrnament, number])[];

type OrnamentState = {
  id: string;
  ornament: HolidayOrnament;
  variant: number;
};

const preview = (name: string, ornament: HolidayOrnament, variant: number): OrnamentState => ({
  id: `holiday-ornaments-${name}`,
  ornament,
  variant,
});

const palette = colorPeriods.flatMap(([ornament, period]) => {
  const art = Array.from({ length: period }, (_, variant) => preview(`${ornament}-${variant}`, ornament, variant));
  if (period > 1) art.push(preview(`${ornament}-svg-default`, ornament, -1));
  return art;
});

export const holidayOrnamentsStates = [
  { id: "holiday-ornaments-palette", width: 312, direction: "ltr", iconWidth: 32, iconHeight: 32, ornaments: palette },
  {
    id: "holiday-ornaments-narrow-frame", width: 18, direction: "ltr", iconWidth: 18, iconHeight: 24,
    ornaments: [preview("narrow", "heart", 5)],
  },
  {
    id: "holiday-ornaments-rtl-frame", width: 112, direction: "rtl", iconWidth: 24, iconHeight: 24,
    ornaments: [preview("rtl", "uaFlag", 0), preview("rtl-clover", "clover", 2)],
  },
] as const;
