import { readFileSync } from 'node:fs';
import { GUEST_SCROLLBAR_CSS, GUEST_SCROLLBAR_SCRIPT } from '@openchamber/sdk';

const guestLook = readFileSync(new URL('./ui-look-cc3aa12a9.css', import.meta.url), 'utf8');
const meta = '<meta name="color-scheme" content="light dark">';
const styles = `<style data-openchamber-guest-styles>${GUEST_SCROLLBAR_CSS}${guestLook}</style>`;
const script = `<script data-openchamber-guest-scrollbar>${GUEST_SCROLLBAR_SCRIPT}</script>`;

export function injectGuestDocumentStyles(html: string) {
  const start = /^\s*<!doctype[^>]*>/i.exec(html)?.[0].length ?? 0;
  return `${html.slice(0, start)}${meta}${html.slice(start)}\n${styles}\n${script}`;
}
