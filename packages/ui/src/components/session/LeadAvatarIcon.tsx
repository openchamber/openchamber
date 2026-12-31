import React from 'react';
import { parseGuestIconRef } from '@openchamber/sdk';
import { Icon } from '@/components/icon/Icon';
import { useLeadIconPacks } from '@/lib/guests/lead-icon-packs';
import { derivedLeadAvatar, isLeadBotKey, LEAD_BOT_ICONS, leadColorValue } from '@/lib/leadAvatar';
import { findLeadIcon, type LeadIconAsset, type LeadImageSource } from '@/lib/leadIconPack';
import { useRuntimeObjectUrl } from '@/lib/runtimeObjectUrl';
import type { SessionLeadAvatar } from '@/lib/sessionLead';
import { cn } from '@/lib/utils';
import { useShownLeadAvatar } from '@/sync/lead-avatar-picks';

type MarkProps = Pick<React.HTMLAttributes<HTMLElement>, 'aria-hidden' | 'aria-label' | 'className' | 'role'>;

type ImageAsset = Extract<LeadIconAsset, { kind: 'png' }>;

const useLeadImageUrl = (source: LeadImageSource | undefined) => useRuntimeObjectUrl(source?.path ?? null, source?.query ?? '', source?.load);

export function LeadImageGlyph({ asset, tint, color, fallback = null, className, ...rest }: MarkProps & {
  asset: ImageAsset;
  tint: boolean;
  color?: string;
  fallback?: React.ReactNode;
}): React.ReactNode {
  const image = useLeadImageUrl(asset.src);
  const details = useLeadImageUrl(tint ? asset.details : undefined);
  if (image.failed) return fallback;
  return (
    <span aria-hidden="true" {...rest} className={cn('relative inline-block', className)} style={color ? { color } : undefined}>
      {image.url && tint ? <span className="absolute inset-0 bg-current" style={{ mask: `url(${JSON.stringify(image.url)}) center / contain no-repeat` }} /> : null}
      {image.url && !tint ? <img alt="" src={image.url} className="absolute inset-0 size-full object-contain" /> : null}
      {details.url ? <img alt="" src={details.url} className="absolute inset-0 size-full object-contain" /> : null}
    </span>
  );
}

export function ExtensionLeadIcon({ directory, icon, color, fallback, className, ...rest }: MarkProps & {
  directory: string;
  icon: string;
  color?: string;
  fallback: React.ReactNode;
}): React.ReactNode {
  const { packs, loading } = useLeadIconPacks(directory);
  const matched = findLeadIcon(packs, icon);
  if (matched?.asset.kind === 'png') {
    return <LeadImageGlyph {...rest} className={className} asset={matched.asset} tint={matched.pack.tint} color={color} fallback={fallback} />;
  }
  return loading ? <span aria-hidden="true" {...rest} className={cn('inline-block', className)} /> : fallback;
}

export function LeadAvatarIcon({ sessionId, avatar: stored, className, ...rest }: MarkProps & { sessionId: string; avatar: SessionLeadAvatar }): React.ReactNode {
  const avatar = useShownLeadAvatar(sessionId, stored, stored.at, stored.directory);
  const color = avatar.color ? leadColorValue(avatar.color) : undefined;
  const markClass = cn(className, !color && 'text-muted-foreground');
  const bot = isLeadBotKey(avatar.icon) ? avatar.icon : derivedLeadAvatar(stored.at).icon;
  const mark = <Icon name={LEAD_BOT_ICONS[bot]} className={markClass} style={color ? { color } : undefined} {...rest} />;
  if (!parseGuestIconRef(avatar.icon)) return mark;
  return <ExtensionLeadIcon {...rest} directory={stored.directory} icon={avatar.icon} color={color} className={markClass} fallback={mark} />;
}
