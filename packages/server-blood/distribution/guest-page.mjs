// What every page of an extension gets from the server, whether or not a release carries extensions of its own.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GUEST_SCROLLBAR_CSS, GUEST_SCROLLBAR_SCRIPT } from '../../sdk/src/scrollbar-style.ts';
import { GUEST_UI_LOOK_CSS } from '../../sdk/src/ui/style.ts';

export const guestPage = {
  head: '<meta name="color-scheme" content="light dark">',
  tail: `\n<style data-openchamber-guest-styles>${GUEST_SCROLLBAR_CSS}${GUEST_UI_LOOK_CSS}</style>\n<script data-openchamber-guest-scrollbar>${GUEST_SCROLLBAR_SCRIPT}</script>`,
};

if (import.meta.main) {
  const bytes = Buffer.from(JSON.stringify(guestPage)).toString('hex').replace(/../g, '\\x$&');
  writeFileSync(join(process.argv[2], 'include/oc_page.inc'), `[7] = "${bytes}",\n`);
}
