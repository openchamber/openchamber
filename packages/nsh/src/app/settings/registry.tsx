import type { JSX } from "nsh";

import type { SettingsPageSlug } from "@/lib/settings/metadata";

export type SettingsPageComponent = () => JSX.Element;

export type SettingsSidebarComponent = (props: { onItemSelect?: () => void }) => JSX.Element;

export type SettingsPageEntry = { page: SettingsPageComponent; sidebar?: SettingsSidebarComponent };

export type SettingsPageRegistry = Partial<Readonly<Record<SettingsPageSlug, SettingsPageEntry>>>;

export function renderRegisteredPage(registry: SettingsPageRegistry | undefined, slug: SettingsPageSlug): (() => JSX.Element) | undefined {
  const Page = registry?.[slug]?.page;
  return Page ? () => <Page /> : undefined;
}

export function renderRegisteredSidebar(
  registry: SettingsPageRegistry | undefined,
  slug: SettingsPageSlug,
  onItemSelect?: () => void,
): (() => JSX.Element) | undefined {
  const Sidebar = registry?.[slug]?.sidebar;
  return Sidebar ? () => <Sidebar onItemSelect={onItemSelect} /> : undefined;
}
