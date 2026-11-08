const COMPOSER_RADIUS_TOKEN = 'var(--radius-xl, 0.75rem)';

// Scale --radius-xl by 5/3 on mobile (0.75rem -> 1.25rem) so themes reach both breakpoints.
export const MOBILE_COMPOSER_RADIUS = `calc(${COMPOSER_RADIUS_TOKEN} * 5 / 3)`;

export function resolveComposerRadius(isMobile: boolean): string {
    return isMobile ? MOBILE_COMPOSER_RADIUS : COMPOSER_RADIUS_TOKEN;
}
