import { context, signal } from "nsh";

type Region = { readonly shown: () => boolean };

const pressed = signal<Region | null>(null);

export const ArrowKeyRegion = context<Region | null>(null);

export const arrowKeyRegion = (shown: () => boolean = () => true): Region => ({ shown });

export const pressArrowKeyRegion = (region: Region) => pressed.set(region);

export const leaveArrowKeyRegion = () => pressed.set(null);

export const arrowKeyRegionPressed = (region: Region) => pressed() === region && region.shown();
