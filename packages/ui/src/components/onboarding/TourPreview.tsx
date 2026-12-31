import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { useI18n } from '@/lib/i18n';
import type { TourStep } from './tour';

const darkImages = {
  models: new URL('./tour-model.webp', import.meta.url).href,
  leads: new URL('./tour-lead.webp', import.meta.url).href,
  catalog: new URL('./tour-catalog.webp', import.meta.url).href,
  github: new URL('./tour-board.webp', import.meta.url).href,
  linear: new URL('./tour-linear.webp', import.meta.url).href,
  phone: new URL('./tour-phone.webp', import.meta.url).href,
  project: new URL('./tour-new.webp', import.meta.url).href,
};

const lightImages: typeof darkImages = {
  models: new URL('./tour-model-light.webp', import.meta.url).href,
  leads: new URL('./tour-lead-light.webp', import.meta.url).href,
  catalog: new URL('./tour-catalog-light.webp', import.meta.url).href,
  github: new URL('./tour-board-light.webp', import.meta.url).href,
  linear: new URL('./tour-linear-light.webp', import.meta.url).href,
  phone: new URL('./tour-phone-light.webp', import.meta.url).href,
  project: new URL('./tour-new-light.webp', import.meta.url).href,
};

function TourImage({ name, ...props }: { name: keyof typeof darkImages; className: string; width?: number; height?: number }) {
  const { currentTheme } = useThemeSystem();
  const images = currentTheme.metadata.variant === 'light' ? lightImages : darkImages;
  return <img {...props} src={images[name]} alt="" />;
}

function PagesPreview() {
  const { t } = useI18n();
  const [page, setPage] = React.useState<'catalog' | 'github' | 'linear'>('catalog');
  const tabs = { catalog: t('integrationsCatalog.sidebar.open'), github: 'GitHub', linear: 'Linear' };
  return <div className="tour-pages">
    <div className="mb-4 flex flex-wrap justify-center gap-1">
      {(['catalog', 'github', 'linear'] as const).map((key) => (
        <Button key={key} variant="chip" size="sm" aria-pressed={page === key} onClick={() => setPage(key)}>
          {tabs[key]}
        </Button>
      ))}
    </div>
    <TourImage className="tour-shot" width={1108} height={676} name={page} />
  </div>;
}

function DevicePreview({ phone, machines }: { phone: boolean; machines: boolean }) {
  const { t } = useI18n();
  const rows = [
    ['Linux server', t('tour.busy', { busy: 3, total: 4 })],
    ['Mac mini', t('tour.busy', { busy: 1, total: 2 })],
    ['Windows PC', t('tour.available', { count: 2 })],
  ];
  return <div className="tour-devices" data-paired={phone && machines} aria-hidden>
    {phone && <TourImage className="tour-phone" width={500} height={1008} name="phone" />}
    {machines && <div className="tour-machines oc-surface-floating oc-glass-floating">
      <strong className="block font-semibold">{t('settings.machines.title')}</strong>
      {rows.map(([name, status]) => <div key={name} className="tour-machine">
        <Icon name="machine" className="shrink-0 text-muted-foreground" />
        <bdi>{name}</bdi>
        <span className="shrink-0 rounded-full bg-[var(--status-success)]" />
        <small className="ms-auto text-end text-muted-foreground">{status}</small>
      </div>)}
    </div>}
  </div>;
}

export function TourPreview({ step, phone, machines }: { step: Exclude<TourStep, 'welcome'>; phone: boolean; machines: boolean }) {
  return <div className="tour-preview grid min-w-0 place-items-center">
    {step === 'pages' ? <PagesPreview /> : step === 'devices' ? <DevicePreview phone={phone} machines={machines} />
      : <TourImage className={`tour-shot tour-${step}`} name={step} />}
  </div>;
}
