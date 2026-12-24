import type { AboutUpdateBannersProps } from "./about-update-banners";

type Offers = {
  main: Omit<NonNullable<AboutUpdateBannersProps["main"]>, "onUpdate"> | null;
  remoteHost: Omit<NonNullable<AboutUpdateBannersProps["remoteHost"]>, "onUpdate"> | null;
  appDownload: AboutUpdateBannersProps["appDownload"];
};

type AboutUpdateBannersState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Offers;
};

const usual = { available: true, version: "2.9.1", currentVersion: "2.9.0" };
const blocked = { ...usual, installBlocked: "opencode-version" } as const;
const none = { main: null, remoteHost: null, appDownload: null };

export const downloadUrl = "https://example.invalid/openchamber.apk";

const download = { version: "2.9.3", url: downloadUrl };

export function describeOfferedVersion(version: string, beside?: string | null): string {
  return version || beside || "?";
}

export const aboutUpdateBannersStates: readonly AboutUpdateBannersState[] = [
  { id: "about-update-banners-empty", width: 460, direction: "ltr", props: none },
  {
    id: "about-update-banners-blocked", width: 460, direction: "ltr",
    props: { ...none, main: { owner: "openchamber", info: blocked }, remoteHost: { info: blocked } },
  },
  {
    id: "about-update-banners-base", width: 460, direction: "ltr",
    props: { ...none, main: { owner: "openchamber", info: usual } },
  },
  {
    id: "about-update-banners-all", width: 460, direction: "ltr",
    props: {
      main: { owner: "app", info: usual },
      remoteHost: { info: { ...usual, version: "2.9.2" } },
      appDownload: download,
    },
  },
  {
    id: "about-update-banners-android", width: 460, direction: "ltr",
    props: { ...none, main: { owner: "server", info: usual }, appDownload: download },
  },
  {
    id: "about-update-banners-missing-info", width: 460, direction: "ltr",
    props: {
      ...none,
      main: { owner: "server", info: null },
      remoteHost: { info: { available: true, currentVersion: "2.8.7" } },
    },
  },
  {
    id: "about-update-banners-download-only", width: 460, direction: "ltr",
    props: { ...none, appDownload: download },
  },
  {
    id: "about-update-banners-download-with-space", width: 460, direction: "ltr",
    props: { ...none, appDownload: { ...download, url: `  ${downloadUrl}  ` } },
  },
  {
    id: "about-update-banners-download-unsupported", width: 460, direction: "ltr",
    props: { ...none, appDownload: { ...download, url: "ftp://example.invalid/openchamber.apk" } },
  },
  {
    id: "about-update-banners-narrow", width: 266, direction: "ltr",
    props: { ...none, main: { owner: "openchamber", info: usual } },
  },
  {
    id: "about-update-banners-rtl", width: 480, direction: "rtl",
    props: {
      ...none,
      main: { owner: "server", info: { ...usual, version: "2.10.0 Canary · 2026-12-10 08:25 (build 12345)" } },
    },
  },
];
