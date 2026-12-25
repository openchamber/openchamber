import { Text, View } from "nsh";

import { getModelDisplayName as getSharedModelDisplayName } from "@/lib/modelDisplay";
import type { ModelMetadata } from "@/types";

import { currentIntlLocale } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { part, type ModelPickerLabels, type ProviderModel } from "./model-picker-model";

const formatUsdCurrency = (value: number) =>
  new NumberFormat(currentIntlLocale(), { style: "currency", currency: "USD", maximumFractionDigits: 4, minimumFractionDigits: 2 }).format(value);

const formatCompactNumber = (value: number) =>
  new NumberFormat(currentIntlLocale(), { notation: "compact", compactDisplay: "short", maximumFractionDigits: 1, minimumFractionDigits: 0 }).format(value);

export const getModelDisplayName = (model: ProviderModel) => getSharedModelDisplayName(model, undefined, { maxLength: 40 });

export const formatModelContextTokens = (value?: number | null) => {
  if (value == null || Number.isNaN(value)) return "";
  if (value === 0) return "0";
  const formatted = formatCompactNumber(value);
  return formatted.endsWith(".0") ? formatted.slice(0, -2) : formatted;
};

const formatCost = (value?: number | null) => (value == null || !Number.isFinite(value) ? "—" : formatUsdCurrency(value));

export const hasTooltipMetadata = (metadata?: ModelMetadata) =>
  Boolean(
    metadata &&
      (metadata.tool_call ||
        metadata.reasoning ||
        metadata.cost?.input !== undefined ||
        metadata.cost?.output !== undefined ||
        (metadata.modalities?.input?.length ?? 0) > 0 ||
        (metadata.modalities?.output?.length ?? 0) > 0),
  );

function CardLine(props: { label?: string; value: string; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row items-center justify-between gap-3 text-muted-foreground">
      <Text class="text-[12.5px] leading-[18px] font-medium">{props.label ?? ""}</Text>
      <Text class="text-[12.5px] leading-[18px] text-foreground">{props.value}</Text>
    </View>
  );
}

export type ModelPickerCardBodyProps = {
  metadata?: ModelMetadata;
  providerName: string | null;
  labels: ModelPickerLabels;
  testID?: string;
};

export function ModelPickerCardBody(props: ModelPickerCardBodyProps) {
  return () => {
    const { metadata, providerName, labels, testID } = props;
    const inputModalities = metadata?.modalities?.input ?? [];
    const outputModalities = metadata?.modalities?.output ?? [];
    const capabilities = [metadata?.tool_call ? labels.capabilityToolCalling : null, metadata?.reasoning ? labels.capabilityReasoning : null].filter(Boolean);
    return (
      <View testID={testID} class="flex-col gap-2 text-start text-[12px] leading-[16px]">
        {providerName ? <CardLine testID={part(testID, "provider")} label={labels.provider} value={providerName} /> : null}
        {capabilities.length > 0 ? <CardLine testID={part(testID, "capabilities")} label={labels.capabilities} value={capabilities.join(", ")} /> : null}
        {inputModalities.length > 0 ? <CardLine testID={part(testID, "input")} label={labels.input} value={inputModalities.join(", ")} /> : null}
        {outputModalities.length > 0 ? <CardLine testID={part(testID, "output")} label={labels.output} value={outputModalities.join(", ")} /> : null}
        {metadata?.cost?.input !== undefined || metadata?.cost?.output !== undefined ? (
          <CardLine
            testID={part(testID, "cost")}
            label={labels.costPerMillion}
            value={`In ${formatCost(metadata?.cost?.input)} · Out ${formatCost(metadata?.cost?.output)}`}
          />
        ) : null}
      </View>
    );
  };
}
