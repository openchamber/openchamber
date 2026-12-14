import { getProviderModelDisplayName } from "@/lib/modelDisplay";
import type { DisplayModel } from "@/lib/modelDisplay";
import { modelVariantNames } from "@/lib/modelVariants";
import type { ModelVariantSource } from "@/lib/modelVariants";
import { findCatalogModel } from "@/lib/opencode/model";

type CatalogModel = DisplayModel & { id: string; modelID: string; variants?: ModelVariantSource };
type CatalogProvider = { id: string; models: CatalogModel[] };

export type TurnFooterModel = { name: string | undefined; variant: string | undefined };

export function turnFooterModel(
  providers: readonly CatalogProvider[],
  providerId: string | null | undefined,
  modelId: string | null | undefined,
  variant: string | null | undefined,
): TurnFooterModel {
  const provider = providerId ? providers.find((entry) => entry.id === providerId) : undefined;
  const name = getProviderModelDisplayName(provider, modelId) || undefined;
  const hasVariants = Boolean(providerId && modelId) && modelVariantNames(findCatalogModel(provider?.models, modelId ?? "")).length > 0;
  return { name, variant: hasVariants ? variant?.trim() || "Default" : undefined };
}
