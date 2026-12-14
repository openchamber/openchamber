export type ArchiveAllDropdownState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  menuOpen?: boolean;
  tooltipOpen?: boolean;
  hasAction: boolean;
};

export const archiveAllDropdownLocale = "de";

export const archiveAllDropdownStates: readonly ArchiveAllDropdownState[] = [
  { id: "archive-all-dropdown-rtl", width: 320, direction: "rtl", tooltipOpen: true, hasAction: true },
  { id: "archive-all-dropdown-base", width: 320, direction: "ltr", hasAction: true },
  { id: "archive-all-dropdown-narrow", width: 160, direction: "ltr", menuOpen: true, hasAction: false },
];
