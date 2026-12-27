import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { BusyDots } from '@/components/ui/busy-dots';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useMachineList } from '@/hooks/useMachineList';
import {
  machineUpdateBlockedText,
  machineUpdateFailureText,
  useMachineUpdate,
  useRequestMachineUpdate,
  type UpdatableMachine,
} from '@/hooks/useMachineUpdate';
import { useI18n } from '@/lib/i18n';
import { useMachineUpdateConfirm } from '@/lib/locations/machine-update';
import type { Machine } from '@/lib/locations/nodes-api';
import { cn } from '@/lib/utils';

export function MachineUpdateStatus({ machine, progressOnly = false, className }: { machine: UpdatableMachine; progressOnly?: boolean; className?: string }) {
  const { t } = useI18n();
  const { support, check, run, running } = useMachineUpdate(machine);
  let text: string | null = null;
  let tone: 'muted' | 'warning' | 'error' = 'muted';
  if (run?.phase === 'installing') text = t('machineUpdate.status.installing', { machine: machine.name });
  else if (run?.phase === 'restarting') text = t('machineUpdate.status.restarting', { machine: machine.name });
  else if (run?.phase === 'queued') text = t('machineUpdate.status.queued', { machine: machine.name });
  else if (run?.phase === 'failed') { text = machineUpdateFailureText(t, machine.name, run); tone = 'error'; }
  else if (progressOnly) text = null;
  else if (support === 'on-machine') { text = t('machineUpdate.onMachineOnce', { machine: machine.name }); tone = 'warning'; }
  else if (check?.kind === 'available') text = t('machineUpdate.status.available', { current: check.current, latest: check.latest });
  else if (check?.kind === 'blocked') { text = machineUpdateBlockedText(t, machine.name, check); tone = 'warning'; }
  if (!text) return null;
  return (
    <div
      dir="auto"
      role="status"
      className={cn(
        'typography-meta',
        tone === 'muted' && 'text-muted-foreground',
        tone === 'warning' && 'text-[var(--status-warning-text)]',
        tone === 'error' && 'text-[var(--status-error-text)]',
        className,
      )}
    >
      {text}
      {running && <BusyDots />}
    </div>
  );
}

export function MachineUpdateAction({ machine, variant, className, onMachineChange }: {
  machine: UpdatableMachine;
  variant: 'row' | 'named' | 'icon';
  className?: string;
  onMachineChange?: (machine: Machine) => void;
}) {
  const { t } = useI18n();
  const { check, run, running, canUpdate } = useMachineUpdate(machine);
  const requestUpdate = useRequestMachineUpdate(onMachineChange);
  if (!canUpdate && !running) return null;
  const label = variant === 'named' ? t('machineUpdate.actionNamed', { machine: machine.name }) : t('machineUpdate.action');
  const tooltip = running
    ? t(run?.phase === 'restarting' ? 'machineUpdate.status.restarting' : 'machineUpdate.status.installing', { machine: machine.name })
    : check?.kind === 'available'
      ? t('machineUpdate.tooltip', { machine: machine.name, current: check.current, latest: check.latest })
      : label;
  const onClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    requestUpdate(machine);
  };

  if (variant === 'icon') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className={cn('inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground oc-control-focus outline-none transition-colors hover:text-foreground disabled:cursor-default', className)}
            onClick={onClick}
            disabled={running}
            aria-busy={running}
            aria-label={tooltip}
          >
            {running ? <Spinner className="size-4" /> : <Icon name="download" className="size-4" />}
          </button>
        </TooltipTrigger>
        <TooltipContent sideOffset={6}>{tooltip}</TooltipContent>
      </Tooltip>
    );
  }

  const glyphSize = variant === 'row' ? 'size-3.5' : 'size-4';
  const button = (
    <Button type="button" size="sm" variant={variant === 'named' ? 'default' : 'outline'} className={cn('shrink-0', className)} disabled={running} aria-busy={running} onClick={onClick}>
      <ButtonFeedback state={running ? 'pending' : null}>
        <Icon name="download" className={glyphSize} />
        {label}
      </ButtonFeedback>
    </Button>
  );
  if (variant === 'row') return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent sideOffset={6}>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

export function MachineUpdateCall({ machineId }: { machineId: string }) {
  const { machines } = useMachineList(true);
  const machine = machines?.find((entry) => entry.id === machineId && entry.linked) ?? null;
  if (!machine) return null;
  return (
    <>
      <MachineUpdateAction machine={machine} variant="named" />
      <MachineUpdateStatus machine={machine} progressOnly className="basis-full text-center" />
    </>
  );
}

export function MachineUpdateConfirmDialog() {
  const { t } = useI18n();
  const pending = useMachineUpdateConfirm((state) => state.pending);
  const close = () => useMachineUpdateConfirm.setState({ pending: null });
  return (
    <Dialog open={pending !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{pending ? t('machineUpdate.confirm.title', { machine: pending.name }) : null}</DialogTitle>
          <DialogDescription>
            {pending && (pending.busy === 1
              ? t('machineUpdate.confirm.busyOne', { machine: pending.name })
              : t('machineUpdate.confirm.busyMany', { machine: pending.name, count: pending.busy }))}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" autoFocus onClick={close}>{t('dialog.common.actions.cancel')}</Button>
          <Button onClick={() => { pending?.start(); close(); }}>{t('machineUpdate.confirm.action')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
