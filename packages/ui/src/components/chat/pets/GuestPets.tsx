import React from 'react';
import { clampPetOrigin, clampPetSize, defaultPetOrigin, petMood, PET_DRAG_THRESHOLD, PET_SIZE_DEFAULT } from 'chamberpets';

import { guestPackageIconSrc } from '@/lib/guests/icon';
import { isGuestActive } from '@/lib/guests/capabilities';
import { isGuestInFolders, toGuestScopePaths } from '@/lib/guests/folders';
import { openGuestSurface } from '@/lib/guests/open-surface';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { useI18n } from '@/lib/i18n';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { pluginModeFromId } from '@/lib/surfaces/modes';

import { useDirectoryStore } from '@/stores/useDirectoryStore';

import { getPetSessionBusy, subscribePetSessionBusy } from './pet-signal';
import { readPetOrigin, writePetOrigin } from './place';

export const GuestPets: React.FC = () => {
  const directory = useDirectoryStore((state) => state.currentDirectory || null);
  const busy = React.useSyncExternalStore(subscribePetSessionBusy, getPetSessionBusy, getPetSessionBusy);
  const guests = useGuestsStore((state) => state.guests);
  const scope = toGuestScopePaths([directory]);
  const pets = guests.filter((guest) => guest.petFace && isGuestActive(guest) && isGuestInFolders(guest, scope));
  const layerRef = React.useRef<HTMLDivElement>(null);
  const { direction } = useI18n();
  if (pets.length === 0) return null;
  const mood = petMood(busy);

  return (
    <div ref={layerRef} className="pointer-events-none absolute inset-0 z-30" data-guest-pets>
      {pets.map((guest, index) => (
        <GuestPet
          key={guest.id}
          guest={guest}
          index={index}
          layerRef={layerRef}
          directory={directory}
          rtl={direction === 'rtl'}
          mood={mood}
        />
      ))}
    </div>
  );
};

type PetProps = {
  guest: InstalledGuest;
  index: number;
  layerRef: React.RefObject<HTMLDivElement | null>;
  directory: string | null;
  rtl: boolean;
  mood: 'idle' | 'thinking';
};

const GuestPet: React.FC<PetProps> = ({ guest, index, layerRef, directory, rtl, mood }) => {
  const size = clampPetSize(guest.petSize ?? PET_SIZE_DEFAULT);
  const face = guest.petFace
    ? guestPackageIconSrc(guest.id, guest.petFace, getRuntimeUrlResolver().authenticatedAsset)
    : undefined;
  const bind = (node: HTMLDivElement | null) => {
    if (!node) return;
    const bounds = layerRef.current?.getBoundingClientRect();
    const origin = readPetOrigin(guest.id) ?? { x: 0, y: 0 };
    if (bounds) {
      if (!readPetOrigin(guest.id)) defaultPetOrigin(origin, bounds.width, bounds.height, size, index, rtl);
      clampPetOrigin(origin, bounds.width, bounds.height, size);
    }
    node.style.left = `${origin.x}px`;
    node.style.top = `${origin.y}px`;
  };
  const openPanel = () => {
    if (!guest.entry) return;
    openGuestSurface({ mode: pluginModeFromId(guest.id), directory, supported: true });
  };

  return (
    <div
      ref={bind}
      role="button"
      tabIndex={0}
      data-guest-pet={guest.id}
      data-mood={mood}
      aria-label={guest.petTitle ?? guest.name}
      className="pointer-events-auto absolute rounded-full"
      style={{ width: size, height: size }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const node = event.currentTarget;
        const startX = event.clientX;
        const startY = event.clientY;
        const origin = { x: node.offsetLeft, y: node.offsetTop };
        let moved = false;
        const move = (next: PointerEvent) => {
          const dx = next.clientX - startX;
          const dy = next.clientY - startY;
          if (!moved && Math.hypot(dx, dy) < PET_DRAG_THRESHOLD) return;
          moved = true;
          const bounds = layerRef.current?.getBoundingClientRect();
          const placed = { x: origin.x + dx, y: origin.y + dy };
          if (bounds) clampPetOrigin(placed, bounds.width, bounds.height, size);
          node.style.left = `${placed.x}px`;
          node.style.top = `${placed.y}px`;
        };
        const up = () => {
          node.removeEventListener('pointermove', move);
          node.removeEventListener('pointerup', up);
          if (moved) writePetOrigin(guest.id, { x: node.offsetLeft, y: node.offsetTop });
          else openPanel();
        };
        node.addEventListener('pointermove', move);
        node.addEventListener('pointerup', up);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        openPanel();
      }}
    >
      {face ? <img src={face} alt="" width={size} height={size} decoding="async" draggable={false} className="h-full w-full rounded-full" /> : null}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-3 end-0 text-xs"
        style={{ opacity: mood === 'thinking' ? 1 : 0 }}
      >
        •
      </span>
    </div>
  );
};
