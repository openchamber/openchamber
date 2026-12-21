import React from 'react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ThinkingLevelMenu } from '@/components/model-picker/ThinkingLevelMenu';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { Icon } from '@/components/icon/Icon';
import { Spinner } from '@/components/ui/spinner';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useModelLists } from '@/hooks/useModelLists';
import { useProviderModelVisibility } from '@/hooks/useProviderModelVisibility';
import { useOpenCodeReadiness } from '@/hooks/useOpenCodeReadiness';
import { useDeviceInfo } from '@/lib/device';
import { isRightToLeft, useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { dropdownTriggerVariants, INLINE_DROPDOWN_TRIGGER_CLASS } from '@/components/ui/dropdown-trigger';
import { selectProvidersForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { ModelPickerList, type ModelPickerEntry, type ModelPickerProvider } from '@/components/model-picker/ModelPickerList';
import { useRemoteCatalogDirectory } from '@/lib/locations/useRemoteCatalogDirectory';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useSpaceModelPicker } from '@/lib/spaces/useSpaceModelPicker';
import { AUTO_MODEL_ID, AUTO_PROVIDER_ID, isAutoModel } from '@/lib/routing/autoModel';
import { selectAutoReady, useRoutingStore } from '@/stores/useRoutingStore';
import { listModelVariantIds, type ModelVariantSource } from '@/lib/modelVariants';
import { formatEffortLabel, getEffortToneClass } from '@/components/chat/mobileControlsUtils';

interface ModelSelectorProps {
    providerId: string;
    modelId: string;
    onChange: (providerId: string, modelId: string) => void;
    variant?: string | null;
    onVariantChange?: (variant: string | undefined) => void;
    className?: string;
    allowedProviderIds?: string[];
    isModelAllowed?: (providerId: string, modelId: string) => boolean;
    placeholder?: string;
    tooltipsEnabled?: boolean;
    dropdownPortalToBody?: boolean;
    directory?: string | null;
    loadFailed?: boolean;
    spaceDirectory?: string | null;
    compact?: boolean;
    offerAuto?: boolean;
    triggerTooltip?: string;
    disabled?: boolean;
}

export const ModelSelector: React.FC<ModelSelectorProps> = ({
    providerId,
    modelId,
    onChange,
    variant,
    onVariantChange,
    className,
    allowedProviderIds,
    isModelAllowed,
    placeholder,
    tooltipsEnabled = true,
    dropdownPortalToBody = false,
    compact = false,
    directory,
    loadFailed = false,
    spaceDirectory,
    offerAuto = false,
    triggerTooltip,
    disabled = false,
}) => {
    const { t } = useI18n();
    const remote = Boolean(nodeIdOfLocation(directory));
    const spaceTarget = React.useMemo(() => {
        const chosenFor = spaceDirectory ?? directory ?? null;
        return chosenFor ? { requestId: null, directory: chosenFor } : null;
    }, [directory, spaceDirectory]);
    const autoReady = useRoutingStore(selectAutoReady);
    const autoEntry = React.useMemo<ModelPickerEntry | null>(() => (offerAuto && autoReady
        ? { providerID: AUTO_PROVIDER_ID, modelID: AUTO_MODEL_ID, model: { id: AUTO_MODEL_ID, name: t('chat.modelControls.autoModel') } }
        : null), [autoReady, offerAuto, t]);
    const isAutoSelected = isAutoModel(providerId, modelId);
    const readiness = useOpenCodeReadiness('models', directory, true);
    const isReady = readiness.isReady;
    const isUnavailable = readiness.isUnavailable || loadFailed;
    const canOpen = isReady && !disabled;
    const spaceCatalog = useRemoteCatalogDirectory(spaceDirectory);
    const providers: ModelPickerProvider[] = useConfigStore((state) => directory === undefined
        ? selectProvidersForDirectory(state, spaceCatalog) : selectProvidersForDirectory(state, directory));
    const loadProviders = useConfigStore((state) => state.loadProviders);
    React.useEffect(() => {
        if (directory !== undefined) void loadProviders({ directory });
    }, [directory, loadProviders]);
    const isMobile = useUIStore((state) => state.isMobile);
    const { hiddenModels } = useProviderModelVisibility(directory ?? spaceDirectory ?? null);
    const toggleFavoriteModel = useUIStore((state) => state.toggleFavoriteModel);
    const isFavoriteModel = useUIStore((state) => state.isFavoriteModel);
    const addRecentModel = useUIStore((state) => state.addRecentModel);
    const providerOrder = useUIStore((state) => state.providerOrder);
    const setProviderOrder = useUIStore((state) => state.setProviderOrder);
    const { favoriteModelsList, recentModelsList } = useModelLists(directory === undefined ? spaceCatalog : directory);
    const { isMobile: deviceIsMobile } = useDeviceInfo();
    const isActuallyMobile = isMobile || deviceIsMobile;

    const [isMobilePanelOpen, setIsMobilePanelOpen] = React.useState(false);
    const [isDropdownOpen, setIsDropdownOpen] = React.useState(false);
    const [searchQuery, setSearchQuery] = React.useState('');
    const [pendingVariants, setPendingVariants] = React.useState<Map<string, string | undefined>>(() => new Map());
    const [renderVersion, setRenderVersion] = React.useState(0);

    const getModelVariantOptions = React.useCallback((pId: string, mId: string) => {
        const provider = providers.find((entry) => entry.id === pId);
        // SAFETY: catalog models carry OpenCode's variants shape (array of { id } or record keyed by id).
        const model = provider?.models?.find((entry) => entry.id === mId) as { variants?: ModelVariantSource } | undefined;
        return listModelVariantIds(model?.variants);
    }, [providers]);

    const currentVariants = React.useMemo(
        () => (providerId && modelId && !isAutoSelected ? getModelVariantOptions(providerId, modelId) : []),
        [getModelVariantOptions, isAutoSelected, modelId, providerId],
    );
    const normalizedVariant = variant && currentVariants.includes(variant) ? variant : undefined;

    const closePicker = React.useCallback(() => {
        setIsMobilePanelOpen(false);
        setIsDropdownOpen(false);
        setSearchQuery('');
        setPendingVariants(new Map());
    }, []);

    const space = useSpaceModelPicker(spaceTarget, providers, isActuallyMobile ? setIsMobilePanelOpen : setIsDropdownOpen);

    const cycleEntryVariant = React.useCallback((
        entry: ModelPickerEntry,
        direction: 1 | -1,
        applyImmediatelyIfSelected: boolean,
    ) => {
        if (!onVariantChange) return false;
        const options = getModelVariantOptions(entry.providerID, entry.modelID);
        if (options.length === 0) return false;
        const key = `${entry.providerID}/${entry.modelID}`;
        const isCurrent = entry.providerID === providerId && entry.modelID === modelId;
        const currentValue = pendingVariants.has(key)
            ? pendingVariants.get(key)
            : (isCurrent ? normalizedVariant : undefined);
        const list: Array<string | undefined> = [undefined, ...options];
        const idx = list.indexOf(currentValue);
        const nextValue = list[((idx >= 0 ? idx : 0) + direction + list.length) % list.length];
        setPendingVariants((prev) => {
            const next = new Map(prev);
            next.set(key, nextValue);
            return next;
        });
        if (applyImmediatelyIfSelected && isCurrent) {
            onVariantChange(nextValue);
        }
        setRenderVersion((version) => version + 1);
        return true;
    }, [getModelVariantOptions, modelId, normalizedVariant, onVariantChange, pendingVariants, providerId]);

    const handleVariantKey = React.useCallback((event: React.KeyboardEvent, entry: ModelPickerEntry) => {
        if (!onVariantChange || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return false;
        const forwardKey = isRightToLeft(event.currentTarget) ? 'ArrowLeft' : 'ArrowRight';
        if (!cycleEntryVariant(entry, event.key === forwardKey ? 1 : -1, false)) return false;
        event.preventDefault();
        event.stopPropagation();
        return true;
    }, [cycleEntryVariant, onVariantChange]);

    const renderThinkingSlot = React.useCallback((entry: ModelPickerEntry, { isHighlighted, isSelected }: { isHighlighted: boolean; isSelected: boolean }) => {
        if (!onVariantChange || (!isHighlighted && !isSelected)) return null;
        if (getModelVariantOptions(entry.providerID, entry.modelID).length === 0) return null;
        const key = `${entry.providerID}/${entry.modelID}`;
        const hasPending = pendingVariants.has(key);
        const effective = hasPending ? pendingVariants.get(key) : (isSelected ? normalizedVariant : undefined);
        const displayLabel = effective ? formatEffortLabel(effective) : t('chat.modelControls.default');
        return (
            <button
                type="button"
                data-model-picker-thinking-button="true"
                aria-label={`${t('chat.modelControls.thinking')}: ${displayLabel}`}
                title={t('chat.modelControls.thinking')}
                onMouseDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                }}
                onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    cycleEntryVariant(entry, 1, true);
                }}
                className={cn(
                    'typography-micro whitespace-nowrap lowercase rounded px-1 -mx-1 transition-colors cursor-pointer hover:bg-interactive-hover',
                    isHighlighted
                        ? (hasPending ? 'text-interactive-selection-foreground' : 'text-interactive-selection-foreground/70 hover:text-interactive-selection-foreground')
                        : (hasPending ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'),
                )}
            >
                <span aria-hidden="true" className="opacity-60">/ </span>{displayLabel}
            </button>
        );
    }, [cycleEntryVariant, getModelVariantOptions, normalizedVariant, onVariantChange, pendingVariants, t]);

    const handleSelect = React.useCallback((entry: ModelPickerEntry) => {
        const key = `${entry.providerID}/${entry.modelID}`;
        const hasPending = pendingVariants.has(key);
        const nextVariant = pendingVariants.get(key);
        onChange(entry.providerID, entry.modelID);
        if (onVariantChange && hasPending) {
            onVariantChange(nextVariant);
        }
        if (!remote && !isAutoModel(entry.providerID, entry.modelID)) addRecentModel(entry.providerID, entry.modelID);
        closePicker();
    }, [remote, addRecentModel, closePicker, onChange, onVariantChange, pendingVariants]);

    const handleSelectNone = React.useCallback(() => {
        onChange('', '');
        if (onVariantChange) onVariantChange(undefined);
        closePicker();
    }, [closePicker, onChange, onVariantChange]);

    const labels = React.useMemo(() => ({
        searchPlaceholder: t('settings.agents.modelSelector.searchPlaceholder'),
        list: t('chat.modelControls.modelListAria'),
        noResults: t('settings.agents.modelSelector.state.noModelsFound'),
        favorites: t('settings.agents.modelSelector.section.favorites'),
        recent: t('settings.agents.modelSelector.section.recent'),
        keyboardHint: t('settings.agents.modelSelector.keyboardHints'),
        notSelected: placeholder || t('settings.agents.modelSelector.notSelected'),
        favorite: t('settings.agents.modelSelector.actions.favorite'),
        unfavorite: t('settings.agents.modelSelector.actions.unfavorite'),
        provider: t('chat.modelControls.provider'),
        capabilities: t('chat.modelControls.capabilities'),
        capabilityToolCalling: t('chat.modelControls.capability.toolCalling'),
        capabilityReasoning: t('chat.modelControls.capability.reasoning'),
        input: t('chat.modelControls.input'),
        output: t('chat.modelControls.output'),
        costPerMillion: t('chat.modelControls.costPerMillion'),
    }), [placeholder, t]);

    const selectedModel = providerId && modelId ? { providerID: providerId, modelID: modelId } : null;
    const displayReady = isReady || Boolean(selectedModel);
    const triggerLabel = React.useMemo(() => {
        if (!providerId || !modelId) {
            return placeholder || t('settings.agents.modelSelector.notSelected');
        }
        if (isAutoSelected) return t('chat.modelControls.autoModel');
        const provider = providers.find((entry) => entry.id === providerId);
        const model = provider?.models?.find((entry) => entry.id === modelId);
        return (typeof model?.name === 'string' && model.name.trim()) || modelId;
    }, [isAutoSelected, modelId, placeholder, providerId, providers, t]);

    const picker = (
        <ModelPickerList
            providers={providers}
            providerOrder={remote ? [] : providerOrder}
            favoriteModels={remote ? [] : favoriteModelsList}
            recentModels={remote ? [] : recentModelsList}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            onSelect={handleSelect}
            labels={labels}
            selectedModel={selectedModel}
            leadingEntry={autoEntry}
            hiddenModels={onVariantChange ? hiddenModels.filter((entry) =>
                entry.providerID !== providerId || entry.modelID !== modelId
            ) : hiddenModels}
            allowedProviderIds={allowedProviderIds}
            isModelAllowed={isModelAllowed}
            space={space}
            includeNotSelected
            onSelectNone={handleSelectNone}
            onEscape={closePicker}
            tooltipsEnabled={tooltipsEnabled && (isActuallyMobile ? isMobilePanelOpen : isDropdownOpen)}
            isFavorite={(entry) => !remote && isFavoriteModel(entry.providerID, entry.modelID)}
            onToggleFavorite={remote ? undefined : (entry) => toggleFavoriteModel(entry.providerID, entry.modelID)}
            onVariantKey={onVariantChange ? handleVariantKey : undefined}
            renderRowEnd={onVariantChange ? renderThinkingSlot : undefined}
            renderVersion={renderVersion}
            {...(isActuallyMobile ? {
                autoFocus: false,
                maxHeightClassName: 'min-h-0 flex-1',
                providersStartCollapsed: true,
                showKeyboardHints: false,
            } : {
                sectionRail: true,
                stickyHeaders: false,
                onReorderProvider: remote ? undefined : setProviderOrder,
            })}
        />
    );

    if (isActuallyMobile) {
        return (
            <>
                <button
                    type="button"
                    onClick={canOpen ? () => setIsMobilePanelOpen(true) : undefined}
                    disabled={!canOpen}
                    className={cn(
                        dropdownTriggerVariants({ size: 'mobile' }),
                        'w-fit max-w-full',
                        className,
                    )}
                >
                    <div className="flex min-w-0 items-center gap-2">
                        {!displayReady ? (
                            <>
                                {isUnavailable ? <Icon name="error-warning" className="h-3.5 w-3.5 text-muted-foreground" /> : <Spinner className="h-3.5 w-3.5 text-muted-foreground" />}
                                <span className="typography-meta text-muted-foreground">{isUnavailable ? t('common.unavailable') : t('common.loading')}</span>
                            </>
                        ) : isAutoSelected ? (
                            <Icon name="openchamber" className="h-3.5 w-3.5 flex-shrink-0" />
                        ) : providerId ? (
                            <ProviderLogo providerId={providerId} className="h-3.5 w-3.5 flex-shrink-0" />
                        ) : (
                            <Icon name="pencil-ai" className="h-3 w-3 text-muted-foreground" />
                        )}
                        {displayReady ? <span className="typography-meta font-medium text-foreground truncate">{triggerLabel}</span> : null}
                    </div>
                    <Icon name="arrow-down-s" className="h-3 w-3 flex-shrink-0 text-muted-foreground" />
                </button>
                <MobileOverlayPanel
                    open={isMobilePanelOpen}
                    onClose={closePicker}
                    title={t('settings.agents.modelSelector.title')}
                    scrollContent={false}
                >
                    {picker}
                </MobileOverlayPanel>
            </>
        );
    }

    const showVariantMenu = !compact && displayReady && Boolean(onVariantChange) && currentVariants.length > 0 && !isAutoSelected;
    const chevron = <Icon name="arrow-down-s" className="size-4 flex-shrink-0 text-muted-foreground" />;

    const trigger = (
        <DropdownMenuTrigger asChild>
            <button
                type="button"
                disabled={!canOpen}
                className={cn(
                    className,
                    INLINE_DROPDOWN_TRIGGER_CLASS,
                    'gap-1.5 ps-1.5',
                    showVariantMenu ? 'pe-0.5' : '-ms-1.5 pe-1.5',
                    canOpen ? 'cursor-pointer hover:bg-interactive-hover/50' : 'opacity-60 cursor-not-allowed',
                )}
                title={compact && displayReady && !triggerTooltip ? triggerLabel : undefined}
            >
                {!displayReady ? (
                    <>
                        {isUnavailable ? <Icon name="error-warning" className="size-4 text-muted-foreground flex-shrink-0" /> : <Spinner className="size-4 text-muted-foreground flex-shrink-0" />}
                        {!compact && (
                            <span className="typography-meta font-medium whitespace-nowrap text-muted-foreground">
                                {isUnavailable ? t('common.unavailable') : t('common.loading')}
                            </span>
                        )}
                    </>
                ) : (
                    <>
                        {isAutoSelected
                            ? <Icon name="openchamber" className="size-4 flex-shrink-0" />
                            : providerId
                                ? <ProviderLogo providerId={providerId} className="size-[17px] flex-shrink-0" />
                                : <Icon name="pencil-ai" className="size-4 flex-shrink-0 text-muted-foreground" />}
                        {!compact && (
                            <span className={cn('typography-meta max-w-[min(48vw,16rem)] truncate text-start font-medium', providerId && modelId ? 'text-foreground' : 'text-muted-foreground')}>
                                {triggerLabel}
                            </span>
                        )}
                    </>
                )}
                {!compact && !showVariantMenu && chevron}
            </button>
        </DropdownMenuTrigger>
    );

    const modelMenu = (
        <DropdownMenu open={canOpen && isDropdownOpen} onOpenChange={(open) => {
            if (!open) closePicker();
            else if (canOpen) setIsDropdownOpen(true);
        }}>
            {triggerTooltip ? <HoverTooltip label={triggerTooltip} side="bottom">{trigger}</HoverTooltip> : trigger}
            <DropdownMenuContent className="w-[min(424px,calc(100vw-2rem))] p-0 flex flex-col" align="start" portalToBody={dropdownPortalToBody}>
                {picker}
            </DropdownMenuContent>
        </DropdownMenu>
    );

    if (!showVariantMenu || !onVariantChange) return modelMenu;

    const variantLabel = normalizedVariant ? formatEffortLabel(normalizedVariant) : t('chat.modelControls.default');
    return (
        <span className="-ms-1.5 inline-grid w-max max-w-full min-w-0 grid-flow-col auto-cols-max items-center">
            {modelMenu}
            <ThinkingLevelMenu
                variants={currentVariants}
                value={normalizedVariant}
                onSelect={onVariantChange}
                contentProps={{ portalToBody: dropdownPortalToBody }}
                trigger={(
                    <button
                        type="button"
                        disabled={!canOpen}
                        aria-label={`${t('chat.modelControls.thinking')}: ${variantLabel}`}
                        className={cn(
                            INLINE_DROPDOWN_TRIGGER_CLASS,
                            'flex-shrink-0 gap-1 ps-1 pe-1.5',
                            canOpen ? 'cursor-pointer hover:bg-interactive-hover/50' : 'opacity-60 cursor-not-allowed',
                        )}
                    >
                        <span aria-hidden="true" className="typography-meta text-muted-foreground/60">/</span>
                        <span className={cn('typography-meta font-medium whitespace-nowrap lowercase', getEffortToneClass(normalizedVariant))}>
                            {variantLabel}
                        </span>
                        {chevron}
                    </button>
                )}
            />
        </span>
    );
};
