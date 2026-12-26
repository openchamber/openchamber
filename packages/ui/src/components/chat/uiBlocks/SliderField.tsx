import React from 'react';
import { blockProps, sliderStart } from './catalog';
import { FormContext, useBlockProps, type NodeProps } from './blockForm';
import { formatWithUnit } from './chartKit';

const SLIDER_CLASS = 'h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[color-mix(in_srgb,var(--foreground)_16%,transparent)] disabled:cursor-not-allowed disabled:opacity-50 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--surface-foreground)] [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[var(--surface-foreground)] pointer-coarse:[&::-webkit-slider-thumb]:h-6 pointer-coarse:[&::-webkit-slider-thumb]:w-6 pointer-coarse:[&::-moz-range-thumb]:h-6 pointer-coarse:[&::-moz-range-thumb]:w-6 forced-colors:forced-color-adjust-none forced-colors:bg-[ButtonText] forced-colors:[&::-webkit-slider-thumb]:bg-[Highlight] forced-colors:[&::-moz-range-thumb]:bg-[Highlight]';

export function Slider({ props }: NodeProps) {
  const value = useBlockProps(blockProps.Slider, props);
  const form = React.useContext(FormContext);
  if (!value) return null;
  const stored = Number(form.values[value.name]);
  const position = Number.isFinite(stored) ? stored : sliderStart(value);
  return (
    <label className="flex max-w-md flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-3 typography-meta">
        <span className="font-medium text-foreground">{value.label || value.name}</span>
        <span className="font-semibold tabular-nums text-foreground">{formatWithUnit(position, value.unit)}</span>
      </span>
      <input
        type="range"
        min={value.min}
        max={value.max}
        step={value.step ?? 1}
        value={position}
        disabled={form.disabled}
        onChange={(event) => form.setValue(value.name, event.target.value)}
        className={SLIDER_CLASS}
      />
      <span className="flex justify-between typography-micro tabular-nums text-muted-foreground">
        <span>{formatWithUnit(value.min, value.unit)}</span>
        <span>{formatWithUnit(value.max, value.unit)}</span>
      </span>
    </label>
  );
}
