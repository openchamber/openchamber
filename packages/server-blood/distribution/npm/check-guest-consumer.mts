import { findInstalledGuest, listInstalledGuests, toPublicGuest } from '@openchamber/web/server/lib/guests/catalog.js';
import type { GuestRecord } from '@openchamber/web/server/lib/guests/contracts.js';
import { declaredInlineWidget } from '@openchamber/web/server/lib/guests/inline-widgets.js';
import { createServiceLifetime } from '@openchamber/web/server/lib/guests/service-lifetime.js';
import { runWorkflowSandbox } from '@openchamber/web/server/lib/workflows/sandbox.js';
import { carryProjectFiles } from '@openchamber/web/server/lib/node-self/project-files.js';

export async function inspect(persistPath: string) {
  const [guest] = await listInstalledGuests({ persistPath });
  const found = await findInstalledGuest(guest.id, persistPath);
  const accents: string[] | undefined = guest.toolAccents?.map(rule => rule.match);
  const widgets: string[] | undefined = guest.inlineWidgets?.map(widget => widget.name);
  const contributions: Pick<GuestRecord, 'toolAccents' | 'inlineWidgets'> = {};
  contributions.toolAccents = found?.toolAccents;
  contributions.inlineWidgets = found?.inlineWidgets;
  const visible = toPublicGuest(guest);
  const widget = declaredInlineWidget(guest, 'Issue', { id: '1' });
  return { accents, widgets, contributions, visible: visible.toolAccents, widget,
    createServiceLifetime, runWorkflowSandbox, carryProjectFiles };
}
