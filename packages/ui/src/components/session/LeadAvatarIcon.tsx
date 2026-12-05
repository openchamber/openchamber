import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { LEAD_BOT_ICONS, leadColorValue, type LeadAvatar } from '@/lib/leadAvatar';
import { cn } from '@/lib/utils';
import { useShownLeadAvatar } from '@/sync/lead-avatar-picks';

type LeadAvatarIconProps = Omit<React.ComponentPropsWithoutRef<'svg'>, 'style' | 'name'> & { sessionId: string; avatar: LeadAvatar };

export function LeadAvatarIcon({ sessionId, avatar: stored, className, ...rest }: LeadAvatarIconProps): React.ReactNode {
  const avatar = useShownLeadAvatar(sessionId, stored);
  return (
    <Icon
      name={LEAD_BOT_ICONS[avatar.icon]}
      className={cn(className, !avatar.color && 'text-muted-foreground')}
      style={avatar.color ? { color: leadColorValue(avatar.color) } : undefined}
      {...rest}
    />
  );
}
