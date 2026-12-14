export const appLinkSecuritySettingsSchemes = [
  "obsidian",
  "linear",
  "example-long-application-link-protocol",
] as const;

const emptySchemes: readonly string[] = [];

export const appLinkSecuritySettingsStates = {
  populated: [
    { id: "app-link-security-settings-base", width: 640, direction: "ltr" },
    { id: "app-link-security-settings-narrow", width: 224, direction: "ltr" },
    { id: "app-link-security-settings-rtl", width: 640, direction: "rtl" },
  ],
  empty: [
    { id: "app-link-security-settings-empty", width: 640, direction: "ltr" },
  ],
  translated: [
    { id: "app-link-security-settings-translated", width: 640, direction: "rtl" },
  ],
} as const;

export type AppLinkSecuritySettingsFixtureCase = keyof typeof appLinkSecuritySettingsStates;

export function appLinkSecuritySettingsCase(fixtureCase: AppLinkSecuritySettingsFixtureCase) {
  return {
    frames: appLinkSecuritySettingsStates[fixtureCase],
    trustedSchemes: fixtureCase === "empty" ? emptySchemes : appLinkSecuritySettingsSchemes,
    locale: fixtureCase === "translated" ? "ar" : "en",
  } as const;
}
