import { getUrlScheme } from '@/lib/url';

export const chatExternalLinkHref = (href: string): string | undefined =>
    getUrlScheme(href) === 'javascript' ? undefined : href;
