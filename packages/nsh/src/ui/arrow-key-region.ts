import { context, signal } from "nsh";

export type Region = { readonly shown: () => boolean; readonly within?: () => Region };

const pressed = signal<Region | null>(null);

export const ArrowKeyRegion = context<Region | null>(null);

export const arrowKeyRegion = (shown: () => boolean = () => true): Region => ({ shown });

const outermost = (region: Region) => region.within?.() ?? region;

export const pressArrowKeyRegion = (region: Region) => pressed.set(outermost(region));

export const leaveArrowKeyRegion = () => pressed.set(null);

export const arrowKeyRegionPressed = (region: Region) => pressed() === outermost(region) && region.shown();
