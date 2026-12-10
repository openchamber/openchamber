export type CelebrationKind = "push" | "merge" | "deletion";

export type Celebration =
  | "halloween"
  | "newYear"
  | "valentines"
  | "stPatricks"
  | "lunarNewYear"
  | "eidAlFitr"
  | "winterHolidays"
  | "ukraineIndependence"
  | "usIndependence"
  | "thanksgiving"
  | "spring"
  | "summer"
  | "autumn"
  | "winter";

export type HolidayOrnament =
  | "heart" | "clover" | "lantern" | "envelope" | "crescent" | "fanous" | "goldStar"
  | "tree" | "bauble" | "gift" | "dreidel" | "uaFlag" | "sunflower" | "uaStar" | "usFlag" | "usStar"
  | "turkey" | "pie" | "mapleLeaf" | "flower" | "sunglasses" | "beachUmbrella" | "cocktail"
  | "book" | "rainUmbrella" | "snowflake";

export type BurstOrigin = { x: number; y: number };

export type CelebrationOptions = {
  kind?: CelebrationKind;
  volleys?: number;
  origin?: BurstOrigin | null;
};

export type FireworksBurst = {
  id: string;
  x: number;
  y: number;
  delay: number;
  radius: number;
  colorVar: FireworksColor;
};

export type FireworksShow = {
  particle: "confetti" | "salute" | "ghost" | "holiday";
  palette: readonly FireworksColor[];
  ornaments: readonly HolidayOrnament[];
  bursts: readonly FireworksBurst[];
};

const LAYOUT = [
  { id: "left", x: 22, y: 58, delay: 0, radius: 120 },
  { id: "center", x: 50, y: 42, delay: 120, radius: 150 },
  { id: "right", x: 78, y: 55, delay: 200, radius: 130 },
] as const;

const PALETTES = {
  default: ["status-success", "primary-base", "status-info", "status-warning"],
  deletion: ["status-error", "status-error", "status-error"],
  newYear: ["status-warning", "primary-base", "status-warning"],
  candy: ["status-warning", "primary-base", "status-error"],
} as const;

export type FireworksColor = (typeof PALETTES)[keyof typeof PALETTES][number];

const HOLIDAY_ORNAMENTS = {
  valentines: ["heart"],
  stPatricks: ["clover"],
  lunarNewYear: ["lantern", "envelope"],
  eidAlFitr: ["crescent", "fanous", "goldStar", "crescent", "fanous", "crescent"],
  winterHolidays: ["tree", "bauble", "gift", "bauble", "dreidel", "bauble"],
  ukraineIndependence: ["uaFlag", "sunflower", "uaStar"],
  usIndependence: ["usFlag", "usStar", "usStar"],
  thanksgiving: ["turkey", "pie", "mapleLeaf", "mapleLeaf"],
  spring: ["flower"],
  summer: ["sunglasses", "beachUmbrella", "cocktail"],
  autumn: ["mapleLeaf", "mapleLeaf", "rainUmbrella", "mapleLeaf", "mapleLeaf", "book"],
  winter: ["snowflake"],
} satisfies Record<Exclude<Celebration, "halloween" | "newYear">, readonly HolidayOrnament[]>;

const CONFETTI_SIZED: ReadonlySet<HolidayOrnament> = new Set(["heart", "flower"]);

export const holidayOrnamentScale = (ornament: HolidayOrnament): number => (CONFETTI_SIZED.has(ornament) ? 1 : 1.5);

const VOLLEY_GAP_MS = 450;
const VOLLEY_SHIFT_X = [0, -9, 9, -4, 4] as const;
const MAX_VOLLEYS = VOLLEY_SHIFT_X.length;
const BASE_ON_SCREEN_MS = 3400;
const GHOST_EXTRA_MS = 800;

const AFTER_ORIGIN_MS = 300;
const ORIGIN_RADIUS = 140;

export const fireworksShowFor = (
  { kind = "push", volleys }: CelebrationOptions,
  celebration: Celebration | null,
  origin: BurstOrigin | null = null,
): FireworksShow => {
  const newYear = celebration === "newYear";
  const ornaments: readonly HolidayOrnament[] =
    celebration && celebration !== "halloween" && celebration !== "newYear" ? HOLIDAY_ORNAMENTS[celebration] : [];
  const particle = celebration === "halloween" ? "ghost" : newYear ? "salute" : ornaments.length > 0 ? "holiday" : "confetti";
  const palette: readonly FireworksColor[] =
    particle === "ghost" ? PALETTES.candy : newYear ? PALETTES.newYear : kind === "deletion" ? PALETTES.deletion : PALETTES.default;
  const requested = (volleys ?? (kind === "merge" ? 2 : 1)) + (newYear ? 1 : 0);
  const count = Math.max(1, Math.min(requested, MAX_VOLLEYS));
  const bursts = Array.from({ length: count }, (_, volley) =>
    LAYOUT.map((burst, index) => ({
      ...burst,
      id: `${burst.id}-${volley}`,
      x: burst.x + VOLLEY_SHIFT_X[volley],
      y: burst.y - (volley % 2) * 8,
      delay: burst.delay + volley * VOLLEY_GAP_MS,
      colorVar: palette[(index + volley) % palette.length],
    })),
  ).flat();
  if (!origin) return { particle, palette, ornaments, bursts };
  return {
    particle,
    palette,
    ornaments,
    bursts: [
      { id: "origin", x: origin.x, y: origin.y, delay: 0, radius: ORIGIN_RADIUS, colorVar: palette[0] },
      ...bursts.map((burst) => ({ ...burst, delay: burst.delay + AFTER_ORIGIN_MS })),
    ],
  };
};

export const burstOriginOf = (
  bounds: { x: number; y: number; width: number; height: number } | null | undefined,
  window: { width: number; height: number },
): BurstOrigin | null => {
  if (!bounds || window.width === 0 || window.height === 0) return null;
  if (bounds.width === 0 && bounds.height === 0) return null;
  return {
    x: ((bounds.x + bounds.width / 2) / window.width) * 100,
    y: ((bounds.y + bounds.height / 2) / window.height) * 100,
  };
};

export const fireworksShowDurationMs = (show: FireworksShow): number =>
  BASE_ON_SCREEN_MS + Math.max(0, ...show.bursts.map((burst) => burst.delay)) + (show.particle === "ghost" ? GHOST_EXTRA_MS : 0);
