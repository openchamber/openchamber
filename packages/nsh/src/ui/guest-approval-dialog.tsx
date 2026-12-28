import { Scroll, Text, View, windowSize } from "nsh";
import { serviceProvides, type GuestCapability } from '@openchamber/sdk';
import { SESSION_EVENT_LABEL_KEYS } from '@/lib/guests/session-event-labels';
import type { InstalledGuest } from '@/lib/guests/types';

import { direction, t, type I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dialogSheetSurface } from "./dialog/sheet-surface";
import { Icon, type IconName } from "./icon";

export type GuestApprovalDialogProps = {
  guest: InstalledGuest | null;
  busy: boolean;
  onApprove: (guest: InstalledGuest) => void;
  onDecline: (guest: InstalledGuest) => void;
  onLater?: () => void;
  onDismiss: () => void;
  guestPanelOpensHere?: boolean;
  sheet?: boolean;
  testID?: string;
};

const CAPABILITY_ROWS = {
  prompt: { icon: 'chat-1', titleKey: 'settings.extensions.capability.prompt', detailKey: 'settings.extensions.capability.prompt.detail' },
  sessions: { icon: 'git-branch', titleKey: 'settings.extensions.capability.sessions', detailKey: 'settings.extensions.capability.sessions.detail' },
  files: { icon: 'file-text', titleKey: 'settings.extensions.capability.files', detailKey: 'settings.extensions.capability.files.detail' },
  model: { icon: 'sparkling', titleKey: 'settings.extensions.capability.model', detailKey: 'settings.extensions.capability.model.detail' },
  shells: { icon: 'terminal-box', titleKey: 'settings.extensions.capability.shells', detailKey: 'settings.extensions.capability.shells.detail' },
  knowledge: { icon: 'file-list-2', titleKey: 'settings.extensions.capability.knowledge', detailKey: 'settings.extensions.capability.knowledge.detail' },
  workflows: { icon: 'flow-chart', titleKey: 'settings.extensions.capability.workflows', detailKey: 'settings.extensions.capability.workflows.detail' },
  notify: { icon: 'notification-3', titleKey: 'settings.extensions.capability.notify', detailKey: 'settings.extensions.capability.notify.detail' },
  microphone: { icon: 'mic', titleKey: 'settings.extensions.capability.microphone', detailKey: 'settings.extensions.capability.microphone.detail' },
  conversation: { icon: 'chat-history', titleKey: 'settings.extensions.capability.conversation', detailKey: 'settings.extensions.capability.conversation.detail' },
  filesystem: { icon: 'hard-drive-2', titleKey: 'settings.extensions.capability.filesystem', detailKey: 'settings.extensions.capability.filesystem.detail' },
  opencode: { icon: 'plug', titleKey: 'settings.extensions.capability.opencode', detailKey: 'settings.extensions.capability.opencode.detail' },
  providerAccounts: { icon: 'plug', titleKey: 'settings.extensions.capability.providerAccounts', detailKey: 'settings.extensions.capability.providerAccounts.detail' },
  service: { icon: 'terminal', titleKey: 'settings.extensions.capability.service', detailKey: 'settings.extensions.capability.service.detail' },
  network: { icon: 'plug', titleKey: 'settings.extensions.capability.network', detailKey: 'settings.extensions.capability.network.detail' },
  origins: { icon: 'global', titleKey: 'settings.extensions.capability.origins', detailKey: 'settings.extensions.capability.origins.detail' },
  urlSchemes: { icon: 'external-link', titleKey: 'settings.extensions.capability.urlSchemes', detailKey: 'settings.extensions.capability.urlSchemes.detail' },
  transcript: { icon: 'history', titleKey: 'settings.extensions.capability.transcript', detailKey: 'settings.extensions.capability.transcript.detail' },
  sessionControl: { icon: 'robot-2', titleKey: 'settings.extensions.capability.sessionControl', detailKey: 'settings.extensions.capability.sessionControl.detail' },
  sessionAnswers: { icon: 'shield-check', titleKey: 'settings.extensions.capability.sessionAnswers', detailKey: 'settings.extensions.capability.sessionAnswers.detail' },
  instructions: { icon: 'book-open', titleKey: 'settings.extensions.capability.instructions', detailKey: 'settings.extensions.capability.instructions.detail' },
  skills: { icon: 'sparkling', titleKey: 'settings.extensions.capability.skills', detailKey: 'settings.extensions.capability.skills.detail' },
  opencodePlugin: { icon: 'puzzle', titleKey: 'settings.extensions.capability.opencodePlugin', detailKey: 'settings.extensions.capability.opencodePlugin.detail' },
  links: { icon: 'link', titleKey: 'settings.extensions.capability.links', detailKey: 'settings.extensions.capability.links.detail' },
  wake: { icon: 'timer', titleKey: 'settings.extensions.capability.wake', detailKey: 'settings.extensions.capability.wake.detail' },
  marks: { icon: 'flag', titleKey: 'settings.extensions.capability.marks', detailKey: 'settings.extensions.capability.marks.detail' },
} satisfies Record<GuestCapability, { icon: IconName; titleKey: I18nKey; detailKey: I18nKey }>;

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const CODE = "break-all font-mono";
const part = (id: string | undefined, name: string) => id === undefined ? undefined : `${id}-${name}`;

function DetailList(props: { id?: string; entries: readonly string[]; bullets?: boolean; mono?: boolean; class?: string }) {
  return (
    <View role="list" class={`gap-0.5 ${props.bullets ? "ps-4" : ""} ${props.class ?? ""}`}>
      {props.entries.map((entry, index) => (
        <View class="relative">
          {props.bullets ? <View class="absolute start-[-0.6875rem] top-[0.5rem] size-[0.1875rem] rounded-full bg-foreground" /> : null}
          <Text testID={part(props.id, `item-${index + 1}`)} class={`${META} ${props.mono ? CODE : ""}`}>{entry}</Text>
        </View>
      ))}
    </View>
  );
}

function ServiceDetails(props: { guest: InstalledGuest; id?: string }) {
  return () => {
    const { guest, id } = props;
    const { service } = guest;
    const exec = service?.permissions?.exec ?? [];
    const sockets = service?.permissions?.sockets ?? [];
    const providers = guest.quota?.providers ?? [];
    const events = guest.sessionEvents?.events ?? [];
    return (
      <>
        {exec.length > 0 ? (
          <Text testID={part(id, "runs")} class={`${META} mt-1`}>
            {t('settings.extensions.capability.service.runs')}{' '}<Text class={CODE}>{exec.join(', ')}</Text>
          </Text>
        ) : null}
        {sockets.length > 0 ? (
          <Text testID={part(id, "sockets")} class={`${META} mt-0.5`}>
            {t('settings.extensions.capability.service.sockets')}{' '}<Text class={CODE}>{sockets.join(', ')}</Text>
          </Text>
        ) : null}
        {serviceProvides(service, 'browser') ? (
          <Text testID={part(id, "browser")} class={`${META} mt-0.5`}>{t('settings.extensions.capability.service.providesBrowser')}</Text>
        ) : null}
        {serviceProvides(service, 'source-control') ? (
          <Text testID={part(id, "source-control")} class={`${META} mt-0.5`}>{t('settings.extensions.capability.service.providesSourceControl', {
            label: guest.sourceControl?.label ?? guest.name,
          })}</Text>
        ) : null}
        {serviceProvides(service, 'notifications') ? (
          <Text testID={part(id, "notifications")} class={`${META} mt-0.5`}>{t('settings.extensions.capability.service.providesNotifications', {
            label: guest.notifications?.label ?? guest.name,
          })}</Text>
        ) : null}
        {serviceProvides(service, 'tracker') ? (
          <View class="mt-0.5 gap-0.5">
            <Text testID={part(id, "tracker")} class={META}>{t('settings.extensions.capability.service.providesTracker', {
              label: guest.tracker?.label ?? guest.name,
            })}</Text>
            <DetailList id={part(id, "tracker")} bullets entries={[
              t('settings.extensions.capability.service.providesTracker.reads'),
              t('settings.extensions.capability.service.providesTracker.writes'),
            ]} />
            <Text testID={part(id, "tracker-tokens")} class={`${META} text-muted-foreground`}>{t('settings.extensions.capability.service.providesTracker.tokens')}</Text>
          </View>
        ) : null}
        {serviceProvides(service, 'quota') ? (
          <View class="mt-0.5 gap-0.5">
            {providers.length > 0 ? (
              <>
                <Text testID={part(id, "quota")} class={META}>{t('settings.extensions.capability.service.providesQuota')}</Text>
                <DetailList id={part(id, "quota")} bullets mono entries={providers} />
                <Text testID={part(id, "quota-credentials")} class={`${META} text-muted-foreground`}>{t('settings.extensions.capability.service.providesQuota.credentials')}</Text>
              </>
            ) : (
              <Text testID={part(id, "quota")} class={META}>{t('settings.extensions.capability.service.providesQuota.none')}</Text>
            )}
          </View>
        ) : null}
        {service?.keepRunning ? (
          <Text testID={part(id, "keep-running")} class={`${META} mt-0.5`}>{t('settings.extensions.capability.service.keepRunning')}</Text>
        ) : null}
        {service?.schedule ? (
          <View class="mt-0.5 gap-0.5">
            <Text testID={part(id, "schedule")} class={META}>{t('settings.extensions.capability.service.schedule')}</Text>
            <DetailList
              id={part(id, "schedule")} bullets mono
              entries={service.schedule.map(({ cron, timezone }) => timezone ? `${cron} (${timezone})` : cron)}
            />
          </View>
        ) : null}
        {guest.mentions ? (
          <Text testID={part(id, "mentions")} class={`${META} mt-0.5`}>{t('settings.extensions.capability.service.mentions')}</Text>
        ) : null}
        {events.length > 0 ? (
          <View class="mt-0.5 gap-0.5">
            <Text testID={part(id, "events")} class={META}>{t('settings.extensions.capability.service.sessionEvents')}</Text>
            <DetailList id={part(id, "events")} bullets entries={events.map((type) => t(SESSION_EVENT_LABEL_KEYS[type]))} />
          </View>
        ) : null}
      </>
    );
  };
}

function listedFor(guest: InstalledGuest, capability: GuestCapability): readonly string[] {
  if (capability === 'filesystem') return guest.filesystem ?? [];
  if (capability === 'origins') return guest.origins ?? [];
  if (capability === 'urlSchemes') return (guest.urlSchemes ?? []).map((scheme) => `${scheme}:`);
  return [];
}

function CapabilityRow(props: { guest: InstalledGuest; capability: GuestCapability; panelOpensHere: boolean; id?: string }) {
  return () => {
    const { guest, capability, id } = props;
    const row = CAPABILITY_ROWS[capability];
    const listed = listedFor(guest, capability);
    const apiOrigin = guest.integration?.apiOrigin;
    const { links, waits } = guest;
    return (
      <View testID={id} class="flex-row items-start gap-3">
        <View testID={part(id, "icon-bg")} class="mt-0.5 size-7 shrink-0 items-center justify-center rounded-md bg-surface-muted">
          <Icon name={row.icon} class="size-4 text-foreground" />
        </View>
        <View class="shrink min-w-0 text-foreground">
          <Text testID={part(id, "title")} class="text-[14px] leading-[20px] font-medium">{t(row.titleKey)}</Text>
          <Text testID={part(id, "detail")} class={`${META} text-muted-foreground`}>{t(row.detailKey)}</Text>
          {listed.length > 0 ? <DetailList id={part(id, "listed")} entries={listed} mono class="mt-1" /> : null}
          {capability === 'network' && apiOrigin ? (
            <Text testID={part(id, "network")} class={`${META} mt-1`}>
              {t('settings.extensions.capability.service.sockets')}{' '}<Text class={CODE}>{apiOrigin}</Text>
            </Text>
          ) : null}
          {capability === 'service' ? <ServiceDetails guest={guest} id={id} /> : null}
          {capability === 'links' && links ? (
            <View class="mt-0.5 gap-0.5">
              <DetailList
                id={part(id, "links")} bullets mono
                entries={[...links.keys.map((key) => `${key}-123`), ...(links.urls ? [`${links.urls.origin}/…`] : [])]}
              />
              <Text testID={part(id, "links")} class={`${META} text-muted-foreground`}>
                {t(links.action === 'attach' ? 'settings.extensions.capability.links.attach'
                  : props.panelOpensHere ? 'settings.extensions.capability.links.open' : 'settings.extensions.capability.links.open.phone')}
              </Text>
            </View>
          ) : null}
          {capability === 'marks' ? (
            <Text testID={part(id, "marks")} class={`${META} mt-0.5`}>
              {t(guest.entry ? 'settings.extensions.capability.marks.panel' : 'settings.extensions.capability.marks.link')}
            </Text>
          ) : null}
          {capability === 'wake' && waits?.length ? (
            <DetailList id={part(id, "waits")} bullets entries={waits.map((wait) => wait.title)} class="mt-1" />
          ) : null}
        </View>
      </View>
    );
  };
}

export function GuestApprovalDialog(props: GuestApprovalDialogProps) {
  const id = (name: string) => part(props.testID, name);
  const dismiss = () => {
    if (props.guest && !props.busy) props.onDismiss();
  };
  const sheet = () => props.sheet ?? dialogSheetSurface();
  return (
    <Dialog open={props.guest !== null}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="max-w-md gap-0"
        ownPadding
        layerStyle={{ direction: direction() }}
        sheet={sheet()}
        showCloseButton={false}
        closeOnEscape={false}
        closeOnBackdropPress={false}
        onCancel={dismiss}
      >
        <Scroll
          class="min-h-0 shrink"
          style={{ maxHeight: windowSize().height - (sheet() ? 12 : 32) }}
          contentClass={sheet() ? "relative gap-4 p-4" : "relative gap-4 p-5"}
        >
          <DialogHeader testID={id("header")}>
            <DialogTitle testID={id("title")}>{t('settings.extensions.dialog.approveTitle', { name: props.guest?.name ?? '' })}</DialogTitle>
            <DialogDescription testID={id("description")}>
              {t('settings.extensions.dialog.approveDescription', {
                name: props.guest?.name ?? '',
                version: props.guest?.version ? `v${props.guest.version}` : '',
              })}
            </DialogDescription>
          </DialogHeader>
          <View role="list" class="gap-3">
            {(() => {
              const guest = props.guest;
              return guest?.capabilities.requested.map((capability) => (
                <CapabilityRow
                  id={id(`capability-${capability}`)}
                  guest={guest}
                  capability={capability}
                  panelOpensHere={props.guestPanelOpensHere ?? true}
                />
              ));
            })()}
          </View>
          <DialogFooter testID={id("footer")}>
            <Button testID={id("decline")} size="sm" variant="ghost" disabled={props.busy}
              onPress={() => {
                const guest = props.guest;
                if (guest && !props.busy) props.onDecline(guest);
              }}
              label={t('settings.extensions.dialog.decline')} />
            {props.onLater ? (
              <Button testID={id("later")} size="sm" variant="outline" disabled={props.busy}
                onPress={() => { if (!props.busy) props.onLater?.(); }}
                label={t('settings.extensions.dialog.later')} />
            ) : null}
            <Button testID={id("approve")} size="sm" disabled={props.busy}
              onPress={() => {
                const guest = props.guest;
                if (guest && !props.busy) props.onApprove(guest);
              }}
              label={t('settings.extensions.dialog.approve')} />
          </DialogFooter>
          <View testID={id("close")} role="button" accessibilityLabel={t('dialog.common.actions.close')} onPress={dismiss}
            class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
            <Icon name="close" />
          </View>
        </Scroll>
      </DialogContent>
    </Dialog>
  );
}
