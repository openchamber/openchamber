import { useLayoutEffect } from "react";

import { LeadAvatarIcon } from "@/components/session/LeadAvatarIcon";
import { formatMessage } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { useLeadAvatarPicks } from "@/sync/lead-avatar-picks";

import { leadAvatarIconStates } from "../../../src/ui/lead-avatar-icon.states";

export function LeadAvatarIconFixture() {
  useLayoutEffect(() => {
    const previous = useLeadAvatarPicks.getState().shown;
    const shown = new Map(previous);
    for (const { id, pick } of leadAvatarIconStates) {
      if (pick) shown.set(id, { avatar: pick.avatar, isCurrent: () => pick.current });
    }
    useLeadAvatarPicks.setState({ shown });
    return () => useLeadAvatarPicks.setState({ shown: previous });
  }, []);

  return (
    <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, padding: 16 }}>
      {leadAvatarIconStates.map(({ id, width, direction, avatar, className, labelKey }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", width }}>
          <LeadAvatarIcon
            data-testid={id}
            sessionId={id}
            avatar={avatar}
            className={className}
            {...(labelKey ? { role: "img", "aria-hidden": false, "aria-label": formatMessage(dict, labelKey) } : {})}
          />
        </div>
      ))}
    </div>
  );
}
