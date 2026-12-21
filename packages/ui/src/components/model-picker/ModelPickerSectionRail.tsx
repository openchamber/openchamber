import React from 'react';
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Icon } from '@/components/icon/Icon';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { cn } from '@/lib/utils';
import type { ModelPickerRailSection } from './useModelPickerSectionRail';

const restrictToVerticalRail: Modifier = ({ transform, draggingNodeRect, containerNodeRect }) => {
  let y = transform.y;
  if (draggingNodeRect && containerNodeRect) {
    const minY = containerNodeRect.top - draggingNodeRect.top;
    const maxY = containerNodeRect.bottom - draggingNodeRect.bottom;
    y = Math.min(Math.max(y, minY), maxY);
  }
  return { ...transform, x: 0, y };
};

const computeRailSubLabels = (sections: readonly ModelPickerRailSection[]): Map<string, string> => {
  const map = new Map<string, string>();
  const byFirstWord = new Map<string, Array<{ sectionKey: string; tokens: string[] }>>();
  for (const section of sections) {
    if (!section.providerId) continue;
    const tokens = section.label.replace(/[()]/g, ' ').trim().split(/[\s\-_/]+/).filter(Boolean);
    const first = (tokens[0] ?? section.providerId).toLowerCase();
    const bucket = byFirstWord.get(first);
    if (bucket) bucket.push({ sectionKey: section.sectionKey, tokens });
    else byFirstWord.set(first, [{ sectionKey: section.sectionKey, tokens }]);
  }
  for (const bucket of byFirstWord.values()) {
    if (bucket.length < 2) continue;
    const candidates = bucket.map((item) => {
      const uniqueToken = item.tokens.slice(1).find((token, idx) => (
        bucket.some((other) => other !== item && other.tokens[idx + 1]?.toLowerCase() !== token.toLowerCase())
      ));
      const raw = uniqueToken ?? item.tokens[item.tokens.length - 1] ?? '';
      return { sectionKey: item.sectionKey, raw };
    });
    const used = new Map<string, number>();
    for (const candidate of candidates) {
      const short = candidate.raw.slice(0, 4);
      const key = short.toLowerCase();
      used.set(key, (used.get(key) ?? 0) + 1);
    }
    for (const candidate of candidates) {
      const short = candidate.raw.slice(0, 4);
      const label = (used.get(short.toLowerCase()) ?? 0) > 1
        ? candidate.raw.slice(-4)
        : short;
      if (label) map.set(candidate.sectionKey, label);
    }
  }
  return map;
};

const RailButtonGlyph: React.FC<{
  section: ModelPickerRailSection;
  isActive: boolean;
  subLabel?: string;
}> = ({ section, isActive, subLabel }) => (
  <>
    {section.sectionKey === 'favorites' ? (
      <Icon name="star-fill" className="size-4" />
    ) : section.sectionKey === 'recent' ? (
      <Icon name="time" className="size-4" />
    ) : section.providerId ? (
      <ProviderLogo
        providerId={section.providerId}
        alt=""
        className={cn('size-4 transition-opacity', isActive ? 'opacity-100' : 'opacity-70 group-hover/rail:opacity-100')}
      />
    ) : null}
    {subLabel ? (
      <span className="text-[8.5px] leading-none font-medium tracking-tight max-w-full truncate px-0.5">
        {subLabel}
      </span>
    ) : null}
  </>
);

const SortableRailButton: React.FC<{
  section: ModelPickerRailSection;
  providerId: string;
  isActive: boolean;
  subLabel?: string;
  disabled: boolean;
  activeButtonRef?: (element: HTMLButtonElement | null) => void;
  onSelect: () => void;
}> = ({ section, providerId, isActive, subLabel, disabled, activeButtonRef, onSelect }) => {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: providerId, disabled });
  return (
    <button
      ref={(element) => {
        setNodeRef(element);
        setActivatorNodeRef(element);
        activeButtonRef?.(element);
      }}
      {...attributes}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      type="button"
      tabIndex={0}
      data-model-picker-rail-section={section.sectionKey}
      aria-label={section.label}
      aria-current={isActive ? 'true' : undefined}
      title={section.label}
      onMouseDown={(event) => {
        listeners?.onMouseDown?.(event);
        event.preventDefault();
      }}
      onClick={onSelect}
      className={cn(
        'group/rail relative flex w-8 shrink-0 flex-col items-center justify-center rounded-md cursor-pointer select-none touch-none transition-colors',
        subLabel ? 'h-9 gap-0.5' : 'h-8',
        isActive
          ? 'bg-interactive-selection text-interactive-selection-foreground'
          : 'text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground',
        isDragging && 'z-10 bg-interactive-selection text-interactive-selection-foreground opacity-85 cursor-grabbing',
      )}
    >
      <RailButtonGlyph section={section} isActive={isActive || isDragging} subLabel={subLabel} />
    </button>
  );
};

interface ModelPickerSectionRailProps {
  sections: readonly ModelPickerRailSection[];
  activeSectionKey: string | null;
  ariaLabel: string;
  onJump: (sectionKey: string) => void;
  onReorderProvider?: (fromProviderId: string, toProviderId: string) => void;
}

export const ModelPickerSectionRail: React.FC<ModelPickerSectionRailProps> = ({
  sections,
  activeSectionKey,
  ariaLabel,
  onJump,
  onReorderProvider,
}) => {
  const lastScrolledActiveRef = React.useRef<string | null>(null);
  const suppressClickRef = React.useRef(false);
  const subLabels = React.useMemo(() => computeRailSubLabels(sections), [sections]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
  );

  const pinnedSections = React.useMemo(
    () => sections.filter((section) => !section.providerId),
    [sections],
  );
  const providerSections = React.useMemo(
    () => sections.filter((section): section is ModelPickerRailSection & { providerId: string } => Boolean(section.providerId)),
    [sections],
  );
  const providerIds = React.useMemo(
    () => providerSections.map((section) => section.providerId),
    [providerSections],
  );
  const canReorder = Boolean(onReorderProvider) && providerSections.length > 1;

  const attachActiveButtonRef = (sectionKey: string) => (element: HTMLButtonElement | null) => {
    if (!element || lastScrolledActiveRef.current === sectionKey) return;
    lastScrolledActiveRef.current = sectionKey;
    element.scrollIntoView({ block: 'nearest' });
  };

  const finishDrag = () => {
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 0);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    finishDrag();
    const { active, over } = event;
    if (!onReorderProvider || !over || active.id === over.id) return;
    onReorderProvider(String(active.id), String(over.id));
  };

  const renderPinnedButton = (section: ModelPickerRailSection) => {
    const isActive = activeSectionKey === section.sectionKey;
    return (
      <button
        key={section.sectionKey}
        ref={isActive ? attachActiveButtonRef(section.sectionKey) : undefined}
        type="button"
        tabIndex={0}
        data-model-picker-rail-section={section.sectionKey}
        aria-label={section.label}
        aria-current={isActive ? 'true' : undefined}
        title={section.label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onJump(section.sectionKey)}
        className={cn(
          'group/rail flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-md cursor-pointer select-none transition-colors',
          isActive
            ? 'bg-interactive-selection text-interactive-selection-foreground'
            : 'text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground',
        )}
      >
        <RailButtonGlyph section={section} isActive={isActive} />
      </button>
    );
  };

  const providerButtons = providerSections.map((section) => {
    const isActive = activeSectionKey === section.sectionKey;
    const subLabel = subLabels.get(section.sectionKey);
    return (
      <SortableRailButton
        key={section.sectionKey}
        section={section}
        providerId={section.providerId}
        isActive={isActive}
        subLabel={subLabel}
        disabled={!canReorder}
        activeButtonRef={isActive ? attachActiveButtonRef(section.sectionKey) : undefined}
        onSelect={() => {
          if (!suppressClickRef.current) onJump(section.sectionKey);
        }}
      />
    );
  });

  return (
    <div
      role="navigation"
      aria-label={ariaLabel}
      data-model-picker-rail="true"
      className="flex w-11 shrink-0 flex-col items-center gap-1 overflow-y-auto border-e border-edge-muted px-1 py-2 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {pinnedSections.map(renderPinnedButton)}
      {pinnedSections.length > 0 && providerSections.length > 0 ? (
        <div className="my-0.5 h-px w-5 shrink-0 bg-edge-muted" aria-hidden="true" />
      ) : null}
      {canReorder ? (
        <div className="flex flex-col items-center gap-1">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalRail]}
            onDragEnd={handleDragEnd}
            onDragCancel={finishDrag}
          >
            <SortableContext items={providerIds} strategy={verticalListSortingStrategy}>
              {providerButtons}
            </SortableContext>
          </DndContext>
        </div>
      ) : providerButtons}
    </div>
  );
};
