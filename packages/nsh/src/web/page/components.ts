import type { Value } from "./dom";
import type { PageProps } from "./seam";

export type EngineComponent = (props: PageProps) => Value;

export type PageComponent = (props: PageProps, engine: EngineComponent) => Value;

const components = new Map<string, PageComponent>();

export function definePageComponent(name: string, component: PageComponent): void {
  components.set(name, component);
}

export const pageComponent = (name: string): PageComponent | undefined => components.get(name);
