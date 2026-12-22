import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOnDemandValue } from '@/hooks/useOnDemandComponent';
import { useI18n, type I18nKey } from '@/lib/i18n';
import type { saveAppearanceLocale } from '@/lib/settings/appearanceLocale';
import { withDeadline } from '@/lib/timing/withDeadline';
import { tourSteps, visibleTourStep, type TourStep } from './tour';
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

function LanguagePicker({ onLocale }: { onLocale: typeof saveAppearanceLocale }) {
  const { t, locale, label, locales } = useI18n();
  return (
    <Select value={locale} onValueChange={(value) => {
      const next = locales.find((entry) => entry === value);
      if (next) void onLocale(next);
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

export type ModelOptions = {
  claude: boolean | undefined;
  free: boolean | undefined;
  connect: { label: string; onSelect: () => void };
};

function ModelIntro({ claude, free, connect }: ModelOptions) {
  const { t } = useI18n();
  return <>
    {free !== false && <Paragraph className={free ? undefined : 'invisible'}>{t('tour.free')}</Paragraph>}
    <Paragraph>{t('tour.providers')}</Paragraph>
    {claude && <Paragraph className="typography-meta">{t('tour.claude')}</Paragraph>}
    <Button variant="outline" onClick={connect.onSelect}><Icon name="add" className="size-4" />{connect.label}</Button>
  </>;
}

export type TourDialogProps = {
  hidden: boolean;
  onClose: () => void;
  onLocale: typeof saveAppearanceLocale;
  onProject: () => void;
  phone: boolean;
  machines: boolean;
  models: ModelOptions | null;
};

async function prepareWelcomeArt() {
  const image = new Image();
  image.src = document.documentElement.classList.contains('dark')
    ? new URL('./chamber-light.webp', import.meta.url).href
    : new URL('./chamber-dawn.webp', import.meta.url).href;
  await withDeadline(1000, image.decode(), 'Tour artwork');
  return image;
}

export function TourDialog({ hidden, onClose, onLocale, onProject, models, machines, phone }: TourDialogProps) {
  const { t, direction } = useI18n();
  const [artFailed, setArtFailed] = React.useState(false);
  const art = useOnDemandValue(!hidden && !artFailed, prepareWelcomeArt, () => setArtFailed(true));
  const steps = tourSteps(models === null, phone, machines);
  const [selection, select] = React.useState<{ from: TourStep; target: TourStep }>({ from: 'welcome', target: 'welcome' });
  const visible = visibleTourStep(selection, models !== null && models.claude === undefined);
  const waiting = visible !== selection.target;
  const index = Math.max(0, steps.indexOf(visible));
  const step = steps[index];
  const setSelected = (target: TourStep) => select({ from: step, target });
  const popup = React.useRef<HTMLDivElement>(null);
  const next = () => {
    if (step !== 'project') return setSelected(steps[index + 1]);
    onClose();
    onProject();
  };
  if (hidden || (!art && !artFailed)) return null;
  return (
    <Dialog open disablePointerDismissal onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent ref={popup} initialFocus={popup} showCloseButton={false} className="tour h-[min(600px,88dvh)] max-[722px]:h-[min(780px,94dvh)] max-w-[960px] gap-0 overflow-hidden p-0"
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
        <div key={step} data-entering={selection.from !== step} className="tour-body min-h-0 flex-1 overflow-y-auto">
          <div className="tour-copy flex flex-col items-start gap-4 text-muted-foreground">
            <DialogTitle className="tour-title text-foreground" aria-live="polite">{t(titles[step])}</DialogTitle>
            {step === 'welcome' && <><Paragraph>{t('tour.welcome')}</Paragraph><LanguagePicker onLocale={onLocale} /></>}
            {step === 'models' && models && <ModelIntro {...models} />}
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
          {step === 'welcome'
            ? art && <div aria-hidden className="tour-art" />
            : <TourPreview step={step} phone={phone} machines={machines} />}
        </div>
        <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 p-4">
          <div>{index > 0 && <Button variant="outline" size="icon" aria-label={t('onboarding.common.actions.back')} aria-busy={waiting} onClick={() => setSelected(steps[index - 1])}>
            {waiting ? <Icon name="loader-4" className="size-4 motion-safe:animate-spin" /> : <Icon name="arrow-left" className="size-4" />}
          </Button>}</div>
          <div className="tour-progress flex">
            {steps.map((item) => (
              <button type="button" key={item} aria-label={t(titles[item])} aria-current={item === step ? 'step' : undefined}
                className="group flex h-9 items-center px-0.5" onClick={() => setSelected(item)}>
                <span className={`h-[3px] rounded-full group-hover:bg-foreground group-focus-visible:bg-foreground ${item === step ? 'w-7 bg-foreground' : 'w-2 bg-foreground/20 sm:w-3'}`} />
              </button>
            ))}
          </div>
          <Button className="justify-self-end" onClick={next} aria-busy={waiting && index === 0}>
            {waiting && index === 0 && <Icon name="loader-4" className="size-4 motion-safe:animate-spin" />}
            {t(step === 'project' ? 'sessions.sidebar.header.actions.addProject' : 'tour.next')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
