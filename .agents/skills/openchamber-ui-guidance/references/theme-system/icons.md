# Icons

Store names typed `IconName` from `@/components/icon/icons` in config, state and data. Use `as const` if inference widens an icon name to `string`.

For new names follow `packages/ui/src/components/icon/README.md` for kebab case, custom glyphs and names the scanner misses. The generator scans source usages and rewrites `sprite.ts`, so a manual edit disappears on the next run. Add the usage first, run `bun run icons:generate`, then inspect the generated changes and check relevant types or build.

```tsx
const items: Array<{ icon: IconName }> = [{ icon: 'stack' }];
return <Icon name={items[0].icon} className="size-4" />;
```

## Provider marks

For server provider `icon.path` use the real logo redrawn in the other provider marks' line style. See `packages/web/server/lib/forgejo/descriptor.ts`. Use monochrome `currentColor` in a 24x24 box with about 2px inset and 2px strokes. Simplify details until readable at 16px. Credit required attribution beside the path, including Forgejo's Caesar Schinas credit and CC BY-SA 4.0 licence.

Gitea's teacup is an original drawing. Replacing it needs a product decision. Open In app marks follow the separate logo geometry rule in the icon README.
