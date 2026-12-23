import React from 'react';
import { fillGuestInlineWidget, GUEST_INLINE_WIDGET_ARG_MAX, type GuestInlineWidget } from '@openchamber/sdk';
import { guestInlineWidgetSchema } from '@openchamber/sdk/schemas';

import { getRuntimeKey } from '@/lib/runtime-switch';

import { guestMay } from './capabilities.ts';
import { isGuestInFolders } from './folders.ts';
import { firstGuestUrlMatch, matchGuestLinkUrls, parseGuestLinkUrl, type GuestLinkUrls } from './links.ts';
import { ChatGuestScopeContext, GuestMachineContext } from './machine-scope-context.ts';
import { useGuestsOn } from './machine-store.ts';
import type { GuestInstallation, InstalledGuest } from './types.ts';

export type GuestInlineWidgetRule = {
  runtimeKey: string;
  guestId: string;
  installation: GuestInstallation;
  name: string;
  args: readonly string[];
  urls: GuestLinkUrls | null;
  template: GuestInlineWidget | null;
  content: boolean;
};

export type GuestInlineWidgetClaim = {
  rule: GuestInlineWidgetRule;
  args: Record<string, string>;
  values: Record<string, string>;
  link: string | null;
  label: string;
};

const installationOf = ({ storageId, version, revision }: InstalledGuest): GuestInstallation => ({ storageId, version, revision });

export const guestInlineWidgetRulesOf = (guests: readonly InstalledGuest[]): GuestInlineWidgetRule[] => guests.flatMap((guest) => {
  if (!guest.inlineWidgets || !guestMay(guest, 'inlineWidgets')) return [];
  return guest.inlineWidgets.map((widget) => ({
    runtimeKey: getRuntimeKey(),
    guestId: guest.id,
    installation: installationOf(guest),
    name: widget.name,
    args: widget.args,
    urls: widget.urls,
    template: widget.widget,
    content: widget.content,
  }));
});

const identifierLabel = (identifier: string): string => (/^\d+$/.test(identifier) ? `#${identifier}` : identifier);

const pickArgs = (rule: GuestInlineWidgetRule, values: Readonly<Record<string, string>>): Record<string, string> | null => {
  const args: Record<string, string> = {};
  for (const name of rule.args) {
    const value = values[name];
    if (value === undefined || value.length > GUEST_INLINE_WIDGET_ARG_MAX) return null;
    args[name] = value;
  }
  return args;
};

export const claimInlineWidgetLink = (rules: readonly GuestInlineWidgetRule[], href: string): GuestInlineWidgetClaim | null => {
  if (!rules.some((rule) => rule.urls)) return null;
  const url = parseGuestLinkUrl(href);
  if (!url) return null;
  return firstGuestUrlMatch(rules, url, (rule, urls) => {
    const match = matchGuestLinkUrls(urls, url);
    if (!match) return null;
    const values = { id: match.identifier, url: match.url };
    const args = pickArgs(rule, values);
    return args ? { rule, args, values, link: href, label: identifierLabel(match.identifier) } : null;
  });
};

export const inlineWidgetClaimKey = ({ rule, args }: GuestInlineWidgetClaim): string => (
  JSON.stringify([rule.runtimeKey, rule.guestId, rule.installation, rule.name, args])
);

export const filledInlineWidgetTemplate = (claim: GuestInlineWidgetClaim): GuestInlineWidget | null => {
  if (!claim.rule.template) return null;
  const filled = guestInlineWidgetSchema.safeParse(fillGuestInlineWidget(claim.rule.template, claim.values));
  return filled.success ? filled.data : null;
};

const currentByMachine = new Map<string | null, { key: string; rules: readonly GuestInlineWidgetRule[] }>();
const stableRules = (nodeId: string | null, rules: readonly GuestInlineWidgetRule[]): readonly GuestInlineWidgetRule[] => {
  const key = JSON.stringify(rules);
  const current = currentByMachine.get(nodeId);
  if (current?.key === key) return current.rules;
  currentByMachine.set(nodeId, { key, rules });
  return rules;
};

export const useGuestInlineWidgetRules = (): readonly GuestInlineWidgetRule[] => {
  const nodeId = React.useContext(GuestMachineContext);
  const scope = React.useContext(ChatGuestScopeContext);
  const guests = useGuestsOn(nodeId);
  const rules = React.useMemo(() => guestInlineWidgetRulesOf(guests.filter((guest) => !scope || isGuestInFolders(guest, scope.paths))), [guests, scope]);
  return React.useMemo(() => stableRules(nodeId, rules), [nodeId, rules]);
};
