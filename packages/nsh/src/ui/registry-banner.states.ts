import type { RegistryResult } from "@/stores/usePluginsStore";

type RegistryBannerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  info?: RegistryResult;
};

const spec = "example-plugin@1.0.0";
const path = "/plugins/example.ts";
const update: RegistryResult = {
  kind: "npm-ok",
  spec,
  name: "example-plugin",
  currentVersion: "1.0.0",
  latestVersion: "2.0.0",
  versions: ["1.0.0", "2.0.0"],
  hasUpdate: true,
};
const network: RegistryResult = { kind: "npm-network", spec, error: "offline" };

export const registryBannerLocale = "uk";

export const registryBannerStates: readonly RegistryBannerState[] = [
  { id: "registry-banner-update", width: 420, direction: "ltr", info: update },
  { id: "registry-banner-no-current", width: 420, direction: "ltr", info: { ...update, currentVersion: null } },
  {
    id: "registry-banner-long",
    width: 465,
    direction: "ltr",
    info: { ...update, currentVersion: "1.0.0-preview.2026.12.10", latestVersion: "2.0.0-rc.1" },
  },
  { id: "registry-banner-network", width: 420, direction: "ltr", info: network },
  {
    id: "registry-banner-missing-version",
    width: 420,
    direction: "ltr",
    info: { ...update, kind: "npm-missing-version", currentVersion: "1.0.0" },
  },
  {
    id: "registry-banner-missing-package",
    width: 420,
    direction: "ltr",
    info: { kind: "npm-missing-package", spec, name: update.name, error: "not found" },
  },
  {
    id: "registry-banner-malformed",
    width: 420,
    direction: "ltr",
    info: { kind: "npm-malformed", spec: "example-plugin@", error: "invalid spec" },
  },
  { id: "registry-banner-path-missing", width: 420, direction: "ltr", info: { kind: "path-missing", spec: path, absolutePath: path } },
  { id: "registry-banner-path-unreadable", width: 420, direction: "ltr", info: { kind: "path-unreadable", spec: path, absolutePath: path } },
  { id: "registry-banner-narrow", width: 200, direction: "ltr", info: network },
  { id: "registry-banner-narrow-update", width: 325, direction: "ltr", info: update },
  { id: "registry-banner-rtl", width: 420, direction: "rtl", info: update },
  { id: "registry-banner-absent", width: 420, direction: "ltr" },
  { id: "registry-banner-current", width: 420, direction: "ltr", info: { ...update, hasUpdate: false } },
  { id: "registry-banner-no-latest", width: 420, direction: "ltr", info: { ...update, latestVersion: null } },
  { id: "registry-banner-path-ok", width: 420, direction: "ltr", info: { kind: "path-ok", spec: path, absolutePath: path } },
  { id: "registry-banner-git-ok", width: 420, direction: "ltr", info: { kind: "git-ok", spec: "github:example/plugin" } },
];

export const registryBannerInfo = Object.fromEntries(
  registryBannerStates.flatMap(({ id, info }) => info ? [[id, info] as const] : []),
);

export const registryBannerColumns = [registryBannerStates.slice(0, 8), registryBannerStates.slice(8)];
