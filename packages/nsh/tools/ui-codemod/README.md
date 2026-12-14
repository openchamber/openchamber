# ui-codemod

Turns a presentational `packages/ui` component into an NSH unit with its proof scaffold, and prints what it could not translate instead of guessing.

```sh
bun install --frozen-lockfile                      # once per worktree, at the repository root
node tools/ui-codemod/codemod.mjs components/chat/sharePages/accountBadges.tsx            # dry run: the report only
node tools/ui-codemod/codemod.mjs <module>... --write [--force] [--report out.json]
```

Run it with Node 24 from `packages/nsh`. It reads the modules with TypeScript 7's `typescript/unstable/sync` API, which Bun cannot host. Module paths are relative to `packages/ui/src`. `--force` writes over a unit that exists.

## What `--write` produces

For the unit `<unit>` (the file name in kebab case):

- `src/ui/<unit>.tsx`: the component;
- `src/ui/<unit>.states.ts`: states built from the props type: a base, one state per boolean, literal value, zero number and long string, a `null` state for nullable props, a narrow frame and an RTL frame;
- `harness/fixtures/<unit>.tsx` and `reference/react/fixtures/<unit>.tsx`, registered in `harness/Harness.tsx` and `reference/react/fixtures/index.ts`;
- `tests/ui/<unit>.test.tsx`: every state is drawn where React draws one, with React's height and fill, in both schemes, and shows React's texts;
- `snapshots/ui/<unit>.snapshot.test.tsx`;
- for a static SVG icon component, `src/ui/svg/<unit>.svg` and an `Image` unit instead of a translated tree.

Then the unit goes through *Proving a unit* in `../../DOCUMENTATION.md`: React evidence (`ref.mjs unit <unit>`), `nsh check`, `nsh test`, the GTK compare.

## What it translates

- Elements: `div`-like tags become `View`; `span`, `label` and inline text tags become `Text`; `p` and headings become `Text` unless they hold elements; `button` becomes `View role="button"` with `onPress`. A view whose children are only text becomes `Text`.
- Attributes: `className` → `class` (`cn` → `cx` from `src/ui/class-names.ts`), `data-testid` → `testID`, `aria-*` → accessibility props, `title` → a `tooltip`, `onClick` → `onPress`. The root gets `testID={props.testID}`.
- Classes: Tailwind 4 classes NSH resolves are copied; `[var(--x)]` becomes the token `x` when the theme defines it; `typography-*` becomes the sizes `packages/ui`'s stylesheets give it; em lengths become px when the element sets its size. Class constants exported from a plain TS module are inlined.
- `<Icon name="x">` becomes `Image` with `icons["x"]` from the generated icon set.
- `const { t } = useI18n()` becomes `t` from `src/lib/i18n`.
- A component that calls hooks runs inside `useHook` (`src/state/hooks`), with `react` aliased to the hooks layer.
- Imports of `packages/ui` TS modules stay when `shared-modules.json` lists them.

## What it reports

A `✗` line is something the unit needs a person or a later lever for; the unit is written all the same so the edit can start from it. The kinds it meets most often across the class-d modules:

- an import of a React module (another component) or of a TS module `shared-modules.json` does not list yet;
- a component tag without an NSH mapping (`Button`, `Tooltip`, `Dialog`, ...);
- DOM refs, pointer and keyboard events that read DOM objects, `svg`/`canvas`/`iframe`/`input`, `memo`/`forwardRef`, spread props;
- a required prop whose value the states file cannot invent (an object type), or a root that is a fragment of several parts.

A `·` line is a note: something it changed on purpose, such as a class it dropped because no stylesheet defines it.
