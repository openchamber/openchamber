import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Input } from '@/components/ui/input';
import { COLOR_PRESETS, isHexColor } from '@/lib/colorPresets';
import { cn } from '@/lib/utils';

const SWATCH_CLASS = 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const SELECTED_CLASS = 'ring-2 ring-foreground ring-offset-2 ring-offset-background';

type SettingsColorFieldLabels = {
  empty: string;
  swatch: (color: string) => string;
  custom: string;
  hex: string;
};

type SettingsColorPreset = { value: string; paint: string; title: string; label: string };

export const SettingsColorField: React.FC<{
  value: string;
  onChange: (value: string) => void;
  labels: SettingsColorFieldLabels;
  legacyCss?: string | null;
  presets?: readonly SettingsColorPreset[];
  hexAlways?: boolean;
}> = ({ value, onChange, labels, legacyCss = null, presets, hexAlways = false }) => {
  const selected = value.toLowerCase();
  const swatches = presets ?? COLOR_PRESETS.map((color) => ({ value: color, paint: color, title: color, label: labels.swatch(color) }));
  const isPreset = swatches.some((preset) => preset.value === selected);
  const isLegacy = selected !== '' && !isPreset && !isHexColor(selected) && legacyCss !== null;
  const isCustom = selected !== '' && !isPreset && !isLegacy;
  const pickerRef = React.useRef<HTMLInputElement>(null);
  const [draft, setDraft] = React.useState(isCustom ? value : '');
  React.useEffect(() => setDraft(isCustom ? value : ''), [value, isCustom]);

  const draftInvalid = draft.trim() !== '' && !isHexColor(draft.trim());
  const commitDraft = () => {
    const next = draft.trim();
    if (next === '' && !isCustom) return;
    if (next === '' || isHexColor(next)) onChange(next.toLowerCase());
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onClick={() => onChange('')}
        aria-pressed={selected === ''}
        className={cn(SWATCH_CLASS, 'border border-border text-muted-foreground', selected === '' && SELECTED_CLASS)}
        title={labels.empty}
        aria-label={labels.empty}
      >
        <Icon name="close" className="h-3.5 w-3.5" />
      </button>
      {isLegacy ? (
        <span aria-hidden="true" className={cn(SWATCH_CLASS, SELECTED_CLASS)} style={{ backgroundColor: legacyCss }} />
      ) : null}
      {swatches.map((preset) => (
        <button
          key={preset.value}
          type="button"
          onClick={() => onChange(preset.value)}
          aria-pressed={selected === preset.value}
          className={cn(SWATCH_CLASS, selected === preset.value && SELECTED_CLASS)}
          style={{ backgroundColor: preset.paint }}
          title={preset.title}
          aria-label={preset.label}
        />
      ))}
      <button
        type="button"
        onClick={() => pickerRef.current?.click()}
        aria-pressed={isCustom}
        className={cn(
          SWATCH_CLASS,
          isCustom ? SELECTED_CLASS : 'border border-dashed border-border text-muted-foreground hover:text-foreground',
        )}
        style={isCustom ? { backgroundColor: selected } : undefined}
        title={labels.custom}
        aria-label={labels.custom}
      >
        {isCustom ? null : <Icon name="add" className="h-3.5 w-3.5" />}
      </button>
      <input
        ref={pickerRef}
        type="color"
        tabIndex={-1}
        aria-hidden="true"
        value={isHexColor(selected) ? selected : '#808080'}
        onChange={(event) => onChange(event.target.value.toLowerCase())}
        className="sr-only"
      />
      {isCustom || hexAlways ? (
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commitDraft}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitDraft();
          }}
          placeholder="#RRGGBB"
          aria-invalid={draftInvalid}
          aria-label={labels.hex}
          className="h-7 w-24 rounded-md px-2 font-mono typography-meta"
        />
      ) : null}
    </div>
  );
};
