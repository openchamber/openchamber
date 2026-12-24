import { mount, signal, Text, View } from "nsh";
import type { RevealOptions, ViewRef } from "nsh";
import type { RefObject } from "react";

import { useWelcomeAccountLinks } from "../../../src/ported/hooks/useWelcomeAccountLinks";
import { useHook } from "../../../src/state/hooks/use-hook";
import { Button } from "../../../src/ui/button";

type FixtureRouter = ReturnType<typeof router>;

function router(queued: boolean) {
  let pending = queued;
  let listener: (() => void) | null = null;
  return {
    route: (open: () => void) => {
      listener = open;
      if (pending) {
        pending = false;
        open();
      }
      return () => { if (listener === open) listener = null; };
    },
    open: () => {
      if (listener) listener();
      else pending = true;
    },
  };
}

function Section(props: { enabled: boolean; route: FixtureRouter["route"]; section: RefObject<ViewRef | null> }) {
  useHook(() => useWelcomeAccountLinks(props.enabled, props.section, props.route));
  return null;
}

function Fixture() {
  const subscribed = signal(false);
  const mounted = signal(true);
  const count = signal(0);
  const last = signal("none");
  const host = router(true);
  const handle: ViewRef = {
    focus() {}, blur() {}, clearSelection() {}, selectAll() {}, animateLayout() {},
    measure: async () => null,
    reveal: (options?: RevealOptions) => {
      count.update((value) => value + 1);
      last.set(`${options?.vertical}:${options?.horizontal}:${options?.animated}`);
    },
  };
  const section: RefObject<ViewRef | null> = { current: handle };
  return (
    <View>
      {mounted() ? <Section enabled={subscribed()} route={host.route} section={section} /> : null}
      <Text>{`reveals:${count()}`}</Text>
      <Text>{`last:${last()}`}</Text>
      <Button testID="toggle" label="Toggle welcome" onPress={() => subscribed.set(!subscribed())} />
      <Button testID="unmount" label="Unmount" onPress={() => mounted.set(false)} />
      <Button testID="link" label="Account notification" onPress={host.open} />
      <Button testID="detach" label="Detach account section" onPress={() => { section.current = null; }} />
    </View>
  );
}

mount(Fixture);
