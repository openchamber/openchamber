export const targets: string[];
export function component(os: string, cpu: string, glibc?: unknown): string;
export function platformComponent(): { name: string; root: string; pkg: { version: string } };
