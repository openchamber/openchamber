import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Input } from '@/components/ui/input';
import { COLOR_PRESETS, isHexColor } from '@/lib/colorPresets';
import { cn } from '@/lib/utils';

const SWATCH_CLASS = 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-shadow outline-none oc-control-focus oc-control-focus-outside';
const SELECTED_CLASS = 'ring-2 ring-foreground ring-offset-2 ring-offset-background';

type SettingsColorFieldLabels = {
  empty: string;
  swatch: (color: string) => string;
  custom: string;
  hex: string;
};

type SettingsColorPreset = { value: string; paint: string; title: string; label: string };

/** The "+" that opens the system color picker, and the hex field beside it once the color is a custom one. */
export const CustomColorPicker: React.FC<{
  value: string;
  isCustom: boolean;
  onChange: (value: string) => void;
  labels: Pick<SettingsColorFieldLabels, 'custom' | 'hex'>;
  buttonClassName: string;
  inputClassName?: string;
  hexAlways?: boolean;
  /** Takes a complete hex color as it is typed, for a form whose Save can be tapped without leaving the field. */
  commitWhileTyping?: boolean;
}> = ({ value, isCustom, onChange, labels, buttonClassName, inputClassName, hexAlways = false, commitWhileTyping = false }) => {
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
    <>
      <button
        type="button"
        onClick={() => pickerRef.current?.click()}
        aria-pressed={isCustom}
        className={buttonClassName}
        style={isCustom ? { backgroundColor: value } : undefined}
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
        value={isHexColor(value) ? value : '#808080'}
        onChange={(event) => onChange(event.target.value.toLowerCase())}
        className="sr-only"
      />
      {isCustom || hexAlways ? (
        <Input
          value={draft}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            if (commitWhileTyping && isHexColor(next.trim())) onChange(next.trim().toLowerCase());
          }}
          onBlur={commitDraft}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitDraft();
          }}
          placeholder="#RRGGBB"
          aria-invalid={draftInvalid}
          aria-label={labels.hex}
          className={cn('h-7 w-24 rounded-md px-2 font-mono typography-meta', inputClassName)}
        />
      ) : null}
    </>
  );
};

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
      <CustomColorPicker
        value={selected}
        isCustom={isCustom}
        onChange={onChange}
        labels={labels}
        hexAlways={hexAlways}
        buttonClassName={cn(
          SWATCH_CLASS,
          isCustom ? SELECTED_CLASS : 'border border-dashed border-border text-muted-foreground hover:text-foreground',
        )}
      />
    </div>
  );
};
