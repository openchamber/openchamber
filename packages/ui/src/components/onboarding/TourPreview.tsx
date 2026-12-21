import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { useI18n } from '@/lib/i18n';
import type { TourStep } from './tour';

const panel = 'oc-surface-floating oc-glass-floating rounded-2xl p-4 typography-ui-label';
const row = 'flex items-center gap-2 py-2';
const models = [
  ['anthropic', 'Opus 5.5'],
  ['google', 'Gemini 4 Neon'],
  ['openai', 'GPT-6.3 Astra'],
  ['deepseek', 'DeepSeek V4.1 Flash'],
];

function ModelPicker() {
  const { t } = useI18n();
  return <div className={`${panel} w-full max-w-[350px]`}>
    <div className="mb-2 flex items-center gap-2 border-b border-edge-muted pb-3 text-muted-foreground">
      <Icon name="search" className="size-4" />{t('chat.modelControls.searchModels')}
    </div>
    <div className={row}><Icon name="git-merge" className="size-4" />{t('chat.modelControls.runInParallel')}</div>
    <div className={`${row} text-muted-foreground`}><Icon name="star" className="size-4" />{t('chat.modelControls.favorites')}</div>
    {models.map(([id, name], index) => <div className={row} key={id}>
      <ProviderLogo providerId={id} className="size-4" ignoreCustomIcon fallback={<Icon name="sparkling" className="size-4" />} />
      <bdi>{name}</bdi>
      {index === 0 && <Icon name="check" className="ms-auto size-4" />}
    </div>)}
  </div>;
}

function LeadPreview() {
  const { t } = useI18n();
  return <div className={`${panel} w-full max-w-[390px]`}>
    <div className="flex items-center gap-2 font-medium"><Icon name="lead" className="size-4" />{t('chat.draftKind.lead')}
      <span className="ms-auto typography-meta text-[var(--status-info-text)]">{t('lead.activeAgents', { active: 2 })}</span>
    </div>
    <div className="oc-tile my-4 rounded-xl p-3">{t('tour.retry')}</div>
    <div className="mb-2 typography-meta text-muted-foreground">{t('chat.leadDigest.now')}</div>
    {[t('tour.resume'), t('tour.test')].map((title, i) => <div className={row} key={title}>
      <Icon name="chat-1" className="size-4 shrink-0 text-muted-foreground" />{title}
      <span dir="ltr" className="ms-auto typography-meta text-[var(--status-info-text)]">{i ? '1:42' : '2:14'}</span>
    </div>)}
  </div>;
}

function PagesPreview() {
  const { t } = useI18n();
  const [page, setPage] = React.useState(0);
  const catalog = page === 0;
  return <div className="w-full max-w-[430px]">
    <div className="mb-4 flex flex-wrap justify-center gap-1">
      {[t('integrationsCatalog.sidebar.open'), 'GitHub', 'Linear'].map((label, index) => (
        <Button key={label} variant="chip" size="sm" aria-pressed={page === index} onClick={() => setPage(index)}>{label}</Button>
      ))}
    </div>
    <div className={panel}>
      <div className="mb-2 font-medium">{t(catalog ? 'integrationsCatalog.sidebar.open' : 'sourceBoard.title')}</div>
      {(catalog ? ['Linear', 'GitHub', 'Figma'] : [t('tour.retry'), t('tour.resume'), t('tour.test')]).map((title, index) => (
        <div key={title} className={`${row} min-h-12 border-t border-edge-muted`}>
          {catalog ? <><Icon name={index === 0 ? 'linear' : index === 1 ? 'github' : 'global'} className="size-4" />{title}
            <Icon name={index ? 'add' : 'check'} className="ms-auto size-4" /></> : <>
            <Icon name={page === 1 ? 'github' : 'linear'} className="size-4 shrink-0" />
            <bdi className="shrink-0 typography-meta text-muted-foreground">{page === 1 ? `#${482 + index}` : `UP-${128 + index}`}</bdi>
            {title}
          </>}
        </div>
      ))}
    </div>
  </div>;
}

function PhonePreview() {
  const { t } = useI18n();
  return <div className="tour-phone oc-surface-floating oc-glass-floating typography-micro">
    <div className="flex flex-col gap-3 px-3 pb-3 pt-2">
      <div dir="ltr" className="grid grid-cols-[1fr_auto_1fr] items-center px-2 font-medium">
        9:41
        <span className="h-3 w-12 rounded-full bg-background ring-1 ring-edge-muted" />
        <svg viewBox="0 0 34 10" className="w-8 justify-self-end" fill="currentColor">
          <path d="M0 9V6h2v3zm3 0V4h2v5zm3 0V2h2v7zm3 0V0h2v9zm23-6h-1v4h1z" />
          <rect x="16" y="1" width="15" height="8" rx="2" fill="none" stroke="currentColor" />
          <rect x="17.5" y="2.5" width="11" height="5" rx="1" />
        </svg>
      </div>
      <div className="flex items-center justify-between border-b border-edge-muted pb-2">
        <Icon name="menu-2" className="size-3.5" />
        <bdi className="font-medium">uploader</bdi>
        <Icon name="more" className="size-3.5" />
      </div>
      <div className="oc-tile max-w-[92%] self-end rounded-xl px-3 py-2">{t('tour.retry')}</div>
      <div dir="ltr" className="flex items-center gap-1.5">
        <Icon name="file-code" className="size-3.5 text-muted-foreground" />upload.ts
        <span className="ms-auto text-[var(--status-success)]">+18</span>
        <span className="text-[var(--status-error)]">−3</span>
      </div>
    </div>
    <div className="row-start-3 self-end p-2">
      <div className="oc-tile flex items-center gap-2 rounded-2xl p-2">
        <Icon name="add" className="size-3.5 shrink-0" />
        <span className="text-muted-foreground">{t('chat.chatInput.placeholder.chatCompact')}</span>
        <Icon name="arrow-up" className="ms-auto size-5 shrink-0 rounded-full bg-foreground p-1 text-background" />
      </div>
      <div className="mx-auto mt-2 h-[3px] w-16 rounded-full bg-foreground/60" />
    </div>
  </div>;
}

function DevicePreview({ phone, machines }: { phone: boolean; machines: boolean }) {
  const { t } = useI18n();
  return <div className="tour-devices" data-paired={phone && machines}>
    {phone && <PhonePreview />}
    {machines && <div className={`tour-machines ${panel}`}>
      <strong>{t('settings.machines.title')}</strong>
      {['Linux', 'Mac mini', 'Windows'].map((name, i) => <div key={name} className={`${row} flex-wrap gap-y-0`}>
        <Icon name="server" className="size-4 text-muted-foreground" />{name}
        <span className="size-1.5 rounded-full bg-[var(--status-success)]" />
        <span className="ms-auto typography-micro text-muted-foreground">{t('settings.machines.slots.running', { busy: 3 - i, total: 4 })}</span>
      </div>)}
    </div>}
  </div>;
}

function DraftPreview() {
  const { t } = useI18n();
  return <div className="w-full">
    <div className="mb-6 text-center text-xl font-medium">{t('chat.emptyState.draftTitleWithProject', { project: 'uploader' })}</div>
    <div className={`${row} typography-meta text-muted-foreground`}><Icon name="folder" className="size-4" />uploader<Icon name="git-branch" className="ms-3 size-4" />main</div>
    <div className={`${panel} oc-composer-sheen`}>
      <span className="text-muted-foreground">{t('chat.chatInput.placeholder.chatCompact')}</span>
      <div className="mt-9 flex items-center gap-2"><Icon name="add" className="size-4" /><span className="ms-auto">{t('agents.builtin.build')}</span><Icon name="send-plane" className="size-4" /></div>
    </div>
    <div className="mt-4 flex flex-wrap justify-center gap-3 typography-meta text-muted-foreground">
      <span>{t('chat.draftPresets.explore.label')}</span><span>{t('chat.draftPresets.debug.label')}</span>
    </div>
  </div>;
}

export function TourPreview({ step, phone, machines }: { step: TourStep; phone: boolean; machines: boolean }) {
  if (step === 'welcome') return <div aria-hidden className="tour-art" />;
  return <div className="grid w-full min-w-0 place-items-center" aria-hidden={step !== 'pages'}>
    {step === 'models' && <ModelPicker />}
    {step === 'leads' && <LeadPreview />}
    {step === 'pages' && <PagesPreview />}
    {step === 'devices' && <DevicePreview phone={phone} machines={machines} />}
    {step === 'project' && <DraftPreview />}
  </div>;
}
