import type { SkillsCatalogItem } from "@/lib/api/types";

export function makeCatalogItems(count: number): SkillsCatalogItem[] {
  return Array.from({ length: count }, (_, index) => {
    const skillName = `skill-${index + 1}`;
    return {
      sourceId: "catalog",
      repoSource: "acme/skills",
      skillDir: `skills/${skillName}`,
      skillName,
      installable: true,
    };
  });
}

export function catalogItemKey(item: SkillsCatalogItem): string {
  return `${item.sourceId}:${item.skillDir}`;
}

export type SkillsCatalogRowsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  height?: number;
  mode: "plain" | "virtual" | "detached";
  items: SkillsCatalogItem[];
};

const sample = makeCatalogItems(3);
const longCatalog = makeCatalogItems(100);

export const skillsCatalogRowsStates: readonly SkillsCatalogRowsState[] = [
  { id: "skills-catalog-rows-empty", width: 320, direction: "ltr", mode: "plain", items: [] },
  { id: "skills-catalog-rows-base", width: 320, direction: "ltr", mode: "plain", items: sample },
  { id: "skills-catalog-rows-narrow", width: 160, direction: "ltr", mode: "plain", items: sample.slice(0, 2) },
  { id: "skills-catalog-rows-rtl", width: 320, direction: "rtl", mode: "plain", items: sample },
  { id: "skills-catalog-rows-virtual", width: 320, height: 168, direction: "ltr", mode: "virtual", items: longCatalog },
  { id: "skills-catalog-rows-detached", width: 320, height: 32, direction: "ltr", mode: "detached", items: longCatalog },
];
