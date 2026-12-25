import type { PageElement } from "./dom";

const elements = new Map<string, () => PageElement>();

export function definePageElement(tag: string, make: () => PageElement): void {
  elements.set(tag, make);
}

export const pageElement = (tag: string): (() => PageElement) | undefined => elements.get(tag);
