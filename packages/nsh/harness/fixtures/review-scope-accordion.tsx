import { signal, Text, View } from "nsh";

import { label, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ReviewScopeAccordion } from "../../src/ui/review-scope-accordion";
import { reviewScopeAccordionExpanded, reviewScopes } from "../../src/ui/review-scope-accordion.states";
import { probe } from "../probe";

function Scope(props: { scope: (typeof reviewScopes)[number]; pin: boolean; listKey: string }) {
  const { id, files, width, height, dir, findRevealKey } = props.scope;
  const expanded = signal<ReadonlySet<string>>(new Set(reviewScopeAccordionExpanded));
  const near = new Set(files.slice(0, 17).map(({ path }) => path));
  const toggle = (path: string, open: boolean) => {
    const next = new Set(expanded());
    if (open) next.add(path);
    else next.delete(path);
    expanded.set(next);
    probe(`toggle:${path}:${open}`)();
  };
  const readingAnchor = () => {
    probe(`anchor:${id}`)();
    return () => { probe(`unanchor:${id}`)(); };
  };
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction: dir }}>
      <ReviewScopeAccordion testID={id} listKey={props.listKey} files={files} expandedFiles={expanded()} nearFiles={near}
        findRevealKey={props.pin ? findRevealKey : null} attachReadingAnchor={readingAnchor}
        registerSectionRef={(path, node) => { if (path === files[0]?.path) probe(`ref:${id}:${node !== null}`)(); }}
        onToggle={toggle} onLiveChange={(path, live) => {
          if (path === files.at(-2)?.path) probe(`live:${path}:${live}`)();
        }}
        renderEntry={(entry, handles) => (
          <View testID={`${id}-${entry.path}`}>
            <View testID={`${id}-${entry.path}-header`} role="button" accessibilityLabel={entry.path}
              accessibilityState={{ expanded: expanded().has(entry.path) }} ref={handles.headerRef}
              onPress={() => toggle(entry.path, !expanded().has(entry.path))}
              class="h-9 justify-center border-b border-border px-3">
              <Text class="truncate text-[13.5px] leading-[20px]">{entry.path}</Text>
            </View>
            {expanded().has(entry.path) ? (
              <View testID={`${id}-${entry.path}-expanded`} class="h-40 justify-start px-3 py-2">
                <Text>Review changes</Text>
              </View>
            ) : null}
          </View>
        )} />
    </View>
  );
}

export function ReviewScopeAccordionFixture() {
  const pin = signal(true);
  const alternate = signal(false);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="flex-row gap-2">
        <Button testID="review-pin" label="Toggle find result" onPress={() => pin.set(!pin())} />
        <Button testID="review-list-key" label="Switch review scope" onPress={() => alternate.set(!alternate())} />
        <Button testID="review-language" label={label("ar")} onPress={() => void showLocale("ar")} />
      </View>
      {reviewScopes.map((scope) => <Scope scope={scope} pin={pin()} listKey={alternate() ? "alternate" : "working"} />)}
    </View>
  );
}
