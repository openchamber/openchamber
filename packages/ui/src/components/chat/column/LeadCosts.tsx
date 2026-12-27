import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { DailyCap, LeadBoard, LeadBoardState } from '@/hooks/useLeadBoard';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { boardCount, boardMoney } from './boardText';

const MILLION = 1_000_000;
const NEAR_PERCENT = 80;
const UNKNOWN = '—';
const GROUPED = /^[1-9]\d{0,2}([.,]\d{3})+$/;

const amount = (text: string) => {
  const plain = text.replace(/\s/g, '');
  const value = GROUPED.test(plain) ? Number.NaN : Number(plain.replace(',', '.'));
  return plain && Number.isFinite(value) && value > 0 ? value : undefined;
};

function CapEditor({ cap, dollars, save, close }: { cap: DailyCap | null; dollars: boolean; save: LeadBoardState['saveCap']; close: () => void }) {
  const { t } = useI18n();
  const [tokens, setTokens] = React.useState(cap?.tokens ? String(cap.tokens / MILLION) : '');
  const [money, setMoney] = React.useState(cap?.dollars ? String(cap.dollars) : '');
  const [busy, setBusy] = React.useState<'save' | 'remove' | null>(null);
  const [failed, setFailed] = React.useState(false);
  const millions = amount(tokens);
  const most = amount(money);
  const valid = Boolean(millions ?? most) && (!tokens.trim() || millions !== undefined) && (!money.trim() || most !== undefined);
  const send = async (kind: 'save' | 'remove', next: DailyCap | { off: true }) => {
    setBusy(kind);
    setFailed(false);
    try {
      await save(next);
      close();
    } catch {
      setFailed(true);
      setBusy(null);
    }
  };
  return <form data-lead-cap-editor="" className="space-y-2 px-2" onSubmit={(event) => {
    event.preventDefault();
    if (!valid || busy) return;
    void send('save', { ...(millions !== undefined && { tokens: Math.max(1, Math.round(millions * MILLION)) }), ...(most !== undefined && { dollars: most }) });
  }}>
    <div className="flex flex-wrap gap-3">
      <label className="min-w-0 flex-[1_1_10rem] space-y-1 typography-meta">
        <span className="block">{t('lead.board.capTokens')}</span>
        <Input value={tokens} inputMode="decimal" autoFocus aria-invalid={tokens.trim() !== '' && millions === undefined} onChange={(event) => setTokens(event.target.value)} />
      </label>
      {dollars ? <label className="min-w-0 flex-[1_1_10rem] space-y-1 typography-meta">
        <span className="block">{t('lead.board.capDollars')}</span>
        <Input value={money} inputMode="decimal" aria-invalid={money.trim() !== '' && most === undefined} onChange={(event) => setMoney(event.target.value)} />
      </label> : null}
    </div>
    <p className="typography-micro text-muted-foreground">{t('lead.board.capHint')}</p>
    {failed ? <p role="alert" className="typography-micro text-status-error">{t('lead.board.capFailed')}</p> : null}
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" size="sm" className="pointer-coarse:min-h-9" disabled={!valid || busy !== null} aria-busy={busy === 'save'}>
        <ButtonFeedback state={busy === 'save' ? 'pending' : null}>{t('projectEditDialog.actions.save')}</ButtonFeedback>
      </Button>
      <Button type="button" size="sm" variant="ghost" className="pointer-coarse:min-h-9" disabled={busy !== null} onClick={close}>{t('dialog.common.actions.cancel')}</Button>
      {cap ? <Button type="button" size="sm" variant="ghost" data-lead-cap-remove="" className="ms-auto pointer-coarse:min-h-9" disabled={busy !== null} aria-busy={busy === 'remove'} onClick={() => void send('remove', { off: true })}>
        <ButtonFeedback state={busy === 'remove' ? 'pending' : null}>{t('lead.board.capRemove')}</ButtonFeedback>
      </Button> : null}
    </div>
  </form>;
}

function Figure({ name, label, value, detail, children }: { name: string; label: string; value: string; detail?: string; children?: React.ReactNode }) {
  return <div className="min-w-0 px-2" data-lead-cost={name}>
    <div className="typography-micro text-muted-foreground">{label}</div>
    <div className="typography-ui-label font-medium tabular-nums text-foreground"><bdi>{value}</bdi></div>
    {detail ? <div className="typography-micro tabular-nums text-muted-foreground">{detail}</div> : null}
    {children}
  </div>;
}

export function LeadCosts({ board, saveCap, askers }: { board: LeadBoard; saveCap: LeadBoardState['saveCap']; askers: string[] }) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = React.useState(false);
  const { budget, spend, unread } = board;
  const known = !unread.includes('budgets');
  const cap = budget?.cap ?? null;
  const percent = budget?.percent ?? 0;
  const week = budget?.week;
  const money = (value: number | null | undefined) => (value ? boardMoney(value, locale) : '');
  const capText = (value: DailyCap) => [value.tokens ? t('lead.board.tokens', { count: boardCount(value.tokens, locale) }) : '', money(value.dollars)].filter(Boolean).join(' · ');
  const dollars = Boolean(cap?.dollars || budget?.spent.cost || week?.total.cost);
  const counted = week && week.landed + week.dropped > 0;
  const total = spend.tokens === null ? '' : [
    t('lead.board.total', { count: boardCount(spend.tokens, locale) }), money(spend.cost),
    spend.own ? t('lead.board.own', { count: boardCount(spend.own, locale) }) : '',
    spend.missing ? t('lead.board.missing', { count: spend.missing.toLocaleString(locale) }) : '',
  ].filter(Boolean).join(' · ');
  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-x-1 gap-y-3 @min-[34rem]:grid-cols-4">
      <Figure name="today" label={t('lead.board.today')} value={budget ? t('lead.board.tokens', { count: boardCount(budget.spent.tokens, locale) }) : UNKNOWN} detail={money(budget?.spent.cost)} />
      <Figure name="cap" label={t('lead.board.cap')} value={cap ? capText(cap) : known ? t('lead.board.capNone') : UNKNOWN}>
        {cap ? <>
          <div role="progressbar" aria-label={t('lead.board.cap')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)} className="my-1 h-1 overflow-hidden rounded-full bg-[var(--interactive-border)]">
            <div className={cn('h-full rounded-full', percent >= 100 ? 'bg-status-error' : percent >= NEAR_PERCENT ? 'bg-status-warning' : 'bg-status-info')} style={{ width: `${Math.min(100, percent)}%` }} />
          </div>
          <div className={cn('typography-micro tabular-nums', percent >= 100 ? 'text-status-error' : 'text-muted-foreground')}>{t('lead.board.capUsed', { percent: (percent / 100).toLocaleString(locale, { style: 'percent' }) })}</div>
        </> : null}
        {known && !editing ? <Button variant="link" size="xs" data-lead-cap-edit="" className="h-auto min-h-6 px-0 pointer-coarse:min-h-9" onClick={() => setEditing(true)}>{t(cap ? 'lead.board.capChange' : 'lead.board.capSet')}</Button> : null}
      </Figure>
      <Figure name="typical" label={t('lead.board.typical')} value={week?.landed ? t('lead.board.tokens', { count: boardCount(week.median, locale) }) : UNKNOWN} detail={t('lead.board.week')} />
      <Figure name="wasted" label={t('lead.board.wasted')} value={counted ? week.wasted.toLocaleString(locale, { style: 'percent', maximumFractionDigits: week.wasted && week.wasted < 0.01 ? 1 : 0 }) : UNKNOWN} detail={t('lead.board.week')} />
    </div>
    {editing ? <CapEditor cap={cap} dollars={dollars} save={saveCap} close={() => setEditing(false)} /> : null}
    {budget?.asked && askers.includes(budget.asked.by) ? <p className="px-2 typography-micro text-status-warning">{budget.asked.cap ? t('lead.board.capAsked', { cap: capText(budget.asked.cap) }) : t('lead.board.capAskedOff')}</p> : null}
    {total ? <p className="px-2 typography-micro tabular-nums text-muted-foreground" data-lead-cost="total">{total}</p> : null}
  </div>;
}
