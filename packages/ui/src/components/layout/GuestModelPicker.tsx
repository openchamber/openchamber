import React from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { ModelPickerList, type ModelPickerEntry, type ModelPickerProvider } from '@/components/model-picker/ModelPickerList';
import { Icon } from '@/components/icon/Icon';
import { Spinner } from '@/components/ui/spinner';
import { useModelLists } from '@/hooks/useModelLists';
import { useOpenCodeReadiness } from '@/hooks/useOpenCodeReadiness';
import { useDeviceInfo } from '@/lib/device';
import { useGuestModelPickStore } from '@/lib/guests/model-pick';
import { useGuestsStore } from '@/lib/guests/store';
import { useI18n } from '@/lib/i18n';
import { selectProvidersForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';

export const GuestModelPicker: React.FC = () => {
  const { t } = useI18n();
  const request = useGuestModelPickStore((state) => state.request);
  const guestName = useGuestsStore((state) => (
    request ? state.guests.find((entry) => entry.id === request.guestId)?.name ?? request.guestId : ''
  ));
  const directory = request?.directory ?? undefined;
  const providers: ModelPickerProvider[] = useConfigStore((state) => selectProvidersForDirectory(state, directory));
  const readiness = useOpenCodeReadiness('models', directory, true);
  const loadFailed = useGuestModelPickStore((state) => state.loadFailed);
  const isReady = readiness.isReady;
  const isUnavailable = readiness.isUnavailable || loadFailed;
  const hiddenModels = useUIStore((state) => state.hiddenModels);
  const toggleFavoriteModel = useUIStore((state) => state.toggleFavoriteModel);
  const isFavoriteModel = useUIStore((state) => state.isFavoriteModel);
  const providerOrder = useUIStore((state) => state.providerOrder);
  const setProviderOrder = useUIStore((state) => state.setProviderOrder);
  const { favoriteModelsList, recentModelsList } = useModelLists(directory);
  const isMobile = useUIStore((state) => state.isMobile);
  const { isMobile: deviceIsMobile } = useDeviceInfo();
  const sheet = isMobile || deviceIsMobile;
  const [searchQuery, setSearchQuery] = React.useState('');

  const labels = React.useMemo(() => ({
    searchPlaceholder: t('settings.agents.modelSelector.searchPlaceholder'),
    list: t('chat.modelControls.modelListAria'),
    noResults: t('settings.agents.modelSelector.state.noModelsFound'),
    favorites: t('settings.agents.modelSelector.section.favorites'),
    recent: t('settings.agents.modelSelector.section.recent'),
    keyboardHint: t('settings.agents.modelSelector.keyboardHints'),
    favorite: t('settings.agents.modelSelector.actions.favorite'),
    unfavorite: t('settings.agents.modelSelector.actions.unfavorite'),
    provider: t('chat.modelControls.provider'),
    capabilities: t('chat.modelControls.capabilities'),
    capabilityToolCalling: t('chat.modelControls.capability.toolCalling'),
    capabilityReasoning: t('chat.modelControls.capability.reasoning'),
    input: t('chat.modelControls.input'),
    output: t('chat.modelControls.output'),
    costPerMillion: t('chat.modelControls.costPerMillion'),
  }), [t]);

  if (!request) return null;

  const cancel = () => request.settle(null);
  const title = t('settings.agents.modelSelector.title');
  const picker = !isReady ? (
    <div role="status" data-guest-model-picker-state={isUnavailable ? 'unavailable' : 'loading'} className="typography-meta flex items-center gap-2 px-4 py-6 text-muted-foreground">
      {isUnavailable ? <Icon name="error-warning" className="size-4" /> : <Spinner className="size-4" />}
      {isUnavailable ? t('common.unavailable') : t('common.loading')}
    </div>
  ) : (
    <ModelPickerList
      providers={providers}
      providerOrder={providerOrder}
      favoriteModels={favoriteModelsList}
      recentModels={recentModelsList}
      searchQuery={searchQuery}
      onSearchQueryChange={setSearchQuery}
      onSelect={(entry: ModelPickerEntry) => request.settle({ providerID: entry.providerID, modelID: entry.modelID })}
      labels={labels}
      selectedModel={request.current}
      hiddenModels={hiddenModels}
      onEscape={cancel}
      isFavorite={(entry) => isFavoriteModel(entry.providerID, entry.modelID)}
      onToggleFavorite={(entry) => toggleFavoriteModel(entry.providerID, entry.modelID)}
      {...(sheet ? {
        autoFocus: false,
        maxHeightClassName: 'min-h-0 flex-1',
        providersStartCollapsed: true,
        sheetCaptions: true,
        tooltipsEnabled: false,
        showKeyboardHints: false,
      } : {
        sectionRail: true,
        stickyHeaders: false,
        onReorderProvider: setProviderOrder,
        reorderProviderTitle: t('chat.modelControls.reorderProviderTitle'),
      })}
    />
  );

  if (sheet) {
    return (
      <MobileOverlayPanel
        open
        onClose={cancel}
        title={title}
        subheader={<p dir="auto" className="typography-meta truncate px-2 text-muted-foreground">{guestName}</p>}
        scrollContent={false}
      >
        {picker}
      </MobileOverlayPanel>
    );
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) cancel(); }}>
      <DialogContent data-guest-model-picker="" className="flex w-[min(424px,calc(100vw-2rem))] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="px-4 pt-4 pb-2">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription dir="auto" className="truncate">{guestName}</DialogDescription>
        </DialogHeader>
        {picker}
      </DialogContent>
    </Dialog>
  );
};
