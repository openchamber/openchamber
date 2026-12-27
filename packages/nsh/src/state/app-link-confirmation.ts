import type { AppLinkConfirmationChoice } from "@ui/components/chat/appLinkConfirmation";
import { getUrlScheme, isAppLinkUrl } from "@/lib/url";
import { useAppLinkTrustStore } from "@/stores/appLinkTrustStore";

import { openConfirmedAppLink } from "../host/open-app-link";
import { openUrl } from "../host/open-url";

export type { AppLinkConfirmationChoice };

type Request = { url: string; resolve: (choice: AppLinkConfirmationChoice) => void };

let pending: Request | null = null;
const listeners = new Set<() => void>();

function show(request: Request | null) {
  pending = request;
  for (const listener of listeners) listener();
}

const open = (url: string) => openConfirmedAppLink(url).then(() => undefined, () => undefined);

export function chosenAppLink(url: string, choice: AppLinkConfirmationChoice): Promise<void> {
  const scheme = getUrlScheme(url);
  if (choice === "cancel" || !scheme || !isAppLinkUrl(url)) return Promise.resolve();
  if (choice === "trust") useAppLinkTrustStore.getState().trustScheme(scheme);
  return open(url);
}

export const isAppLinkTrusted = (url: string): boolean =>
  isAppLinkUrl(url) && useAppLinkTrustStore.getState().isSchemeTrusted(getUrlScheme(url) ?? "");

export function openAppLinkWithConfirmation(url: string): Promise<void> {
  if (!isAppLinkUrl(url)) return Promise.resolve();
  if (isAppLinkTrusted(url)) return open(url);
  pending?.resolve("cancel");
  return new Promise<AppLinkConfirmationChoice>((resolve) => show({ url, resolve })).then((choice) => chosenAppLink(url, choice));
}

export function settleAppLinkConfirmation(choice: AppLinkConfirmationChoice): void {
  const request = pending;
  show(null);
  request?.resolve(choice);
}

export function subscribeAppLinkConfirmation(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const getAppLinkConfirmationSnapshot = (): Request | null => pending;

export function openPressedLink(url: string): void {
  if (isAppLinkUrl(url)) void openAppLinkWithConfirmation(url);
  else void openUrl(url).catch(() => undefined);
}
