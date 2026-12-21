import React from 'react';
import { useConnectProviderAction } from '@/components/chat/useConnectProviderAction';
import { Icon } from '@/components/icon/Icon';
import { useDeviceClientAuth } from '@/components/sections/remote-instances/useDeviceClientAuth';
import { useProviderIntegrations } from '@/components/sections/providers/useProviderIntegrations';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { sessionEvents } from '@/lib/sessionEvents';
import { saveAppearanceLocale } from '@/lib/settings/appearanceLocale';
import { useConfigStore } from '@/stores/useConfigStore';
import { useEnterpriseMode, useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { tourSteps, type TourStep } from './tour';
import { TourPreview } from './TourPreview';
import './tour.css';

const titles = {
  welcome: 'onboarding.chooser.title',
  models: 'tour.models',
  leads: 'tour.leads',
  pages: 'tour.pages',
  devices: 'tour.devices',
  project: 'tour.project',
} satisfies Record<TourStep, I18nKey>;

function LanguagePicker() {
  const { t, locale, label, locales } = useI18n();
  return (
    <Select value={locale} onValueChange={(value) => {
      const next = locales.find((entry) => entry === value);
      if (next) void saveAppearanceLocale(next);
    }}>
      <SelectTrigger aria-label={t('settings.appearance.language.label')}>
        <Icon name="global" className="size-4" />
        <SelectValue>{label(locale)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {locales.map((item) => {
          const name = new Intl.DisplayNames([item], { type: 'language' }).of(item);
          return <SelectItem key={item} value={item}><bdi lang={item}>{name ?? label(item)}</bdi></SelectItem>;
        })}
      </SelectContent>
    </Select>
  );
}

function Paragraph({ children, className }: { children: string; className?: string }) {
  return <p className={className}>{children.split('**').map((text, index) =>
    index % 2 ? <strong key={text} className="font-semibold text-foreground">{text}</strong> : text,
  )}</p>;
}

function ModelIntro() {
  const { t } = useI18n();
  const connect = useConnectProviderAction(null, () => {});
  const { catalog } = useProviderIntegrations(null, getRuntimeKey());
  const claude = catalog?.integrations.some((item) => item.id === 'claude-agent');
  const free = useConfigStore((s) => s.providers.some((provider) => provider.id === 'opencode'
    && provider.models.some((model) => model.cost.some((rate) => !rate.tier && rate.input === 0 && rate.output === 0))));
  return <>
    <Paragraph>{t('tour.providers')}</Paragraph>
    <Button variant="outline" onClick={connect.onSelect}><Icon name="add" className="size-4" />{connect.label}</Button>
    <Paragraph className={free ? undefined : 'invisible'}>{t('tour.free')}</Paragraph>
    <Paragraph className={claude ? 'typography-meta' : 'typography-meta invisible'}>{t('tour.claude')}</Paragraph>
  </>;
}

export function ProductTour({ hidden, onClose }: { hidden: boolean; onClose: () => void }) {
  const { t, direction } = useI18n();
  const enterprise = useEnterpriseMode();
  const machines = useEnterprisePolicyStore((s) => s.remoteMachines);
  const phone = Boolean(useDeviceClientAuth().deviceAuth);
  const steps = tourSteps(enterprise, phone, machines);
  const [selected, setSelected] = React.useState<TourStep>('welcome');
  const index = Math.max(0, steps.indexOf(selected));
  const step = steps[index];
  const popup = React.useRef<HTMLDivElement>(null);
  const next = () => {
    if (step !== 'project') return setSelected(steps[index + 1]);
    onClose();
    sessionEvents.requestDirectoryDialog();
  };
  if (hidden) return null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent ref={popup} initialFocus={popup} showCloseButton={false} className="tour h-[min(600px,88dvh)] max-w-[960px] gap-0 overflow-hidden p-0"
        onKeyDown={(event) => {
          if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
            || event.nativeEvent.isComposing || event.target instanceof Element && event.target.closest('[role="combobox"][aria-expanded="true"],[role="listbox"]')) return;
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            const forward = (event.key === 'ArrowRight') === (direction === 'ltr');
            setSelected(steps[index + (forward ? 1 : -1)] ?? step);
          } else if (event.key === 'Enter' && event.target === event.currentTarget) {
            event.preventDefault();
            next();
          }
        }}>
        <div className="flex justify-end px-4 pt-3">
          <Button variant="ghost" size="sm" onClick={onClose}>{t('tour.skip')}</Button>
        </div>
        <div key={step} className="tour-body min-h-0 flex-1 overflow-y-auto">
          <div className="tour-copy flex flex-col items-start gap-4 text-muted-foreground">
            <DialogTitle className="tour-title text-foreground" aria-live="polite">{t(titles[step])}</DialogTitle>
            {step === 'welcome' && <><Paragraph>{t('tour.welcome')}</Paragraph><LanguagePicker /></>}
            {step === 'models' && <ModelIntro />}
            {step === 'leads' && <><Paragraph>{t('tour.session')}</Paragraph><Paragraph>{t('tour.lead')}</Paragraph></>}
            {step === 'pages' && <>
              <Paragraph>{t('tour.issues', { pages: t('sessions.sidebar.activity.pagesTitle'), catalog: t('integrationsCatalog.sidebar.open') })}</Paragraph>
              <Paragraph>{t('tour.board', { board: t('sourceBoard.title') })}</Paragraph>
            </>}
            {step === 'devices' && <>
              {phone && <Paragraph>{t('tour.phone')}</Paragraph>}
              {machines && <Paragraph>{t('tour.machines')}</Paragraph>}
            </>}
            {step === 'project' && <Paragraph>{t('tour.folder')}</Paragraph>}
          </div>
          <TourPreview step={step} phone={phone} machines={machines} />
        </div>
        <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 p-4">
          <div>{index > 0 && <Button variant="outline" size="icon" aria-label={t('onboarding.common.actions.back')} onClick={() => setSelected(steps[index - 1])}>
            <Icon name="arrow-left" className="size-4" />
          </Button>}</div>
          <div className="flex">
            {steps.map((item) => (
              <button type="button" key={item} aria-label={t(titles[item])} aria-current={item === step ? 'step' : undefined}
                className="group flex h-9 items-center px-0.5" onClick={() => setSelected(item)}>
                <span className={`h-[3px] rounded-full group-hover:bg-foreground group-focus-visible:bg-foreground ${item === step ? 'w-6 bg-foreground' : 'w-2 bg-edge-strong sm:w-3'}`} />
              </button>
            ))}
          </div>
          <Button className="justify-self-end" onClick={next}>{t(step === 'project' ? 'sessions.sidebar.header.actions.addProject' : 'tour.next')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
