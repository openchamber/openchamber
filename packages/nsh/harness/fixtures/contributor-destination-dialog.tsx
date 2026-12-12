import { host, platform, signal, View } from "nsh";
import type { ContributorDestinationCandidate } from "@/components/views/git/contributorDestination";

import { direction, showLocale } from "../../src/lib/i18n";
import { ContributorDestinationDialog } from "../../src/ui/contributor-destination-dialog";
import { contributorDestinationDialogStates } from "../../src/ui/contributor-destination-dialog.states";
import { probe } from "../probe";

const fixture = ({ id, locale, props }: (typeof contributorDestinationDialogStates)[number]) =>
  function ContributorDestinationDialogFixture() {
    const candidates = signal<ContributorDestinationCandidate[] | null>(props.candidates);
    const ready = signal(locale === "en");
    if (locale !== "en") void showLocale(locale).then((shown) => ready.set(shown));
    if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
    const selected = probe(`${id}:onSelect`);

    return (
      <View testID="fixture" class="self-stretch flex-1 bg-background text-foreground" style={{ direction: direction() }}>
        {ready() ? (
          <ContributorDestinationDialog
            testID={id}
            candidates={candidates()}
            onSelect={(name) => {
              selected();
              probe(name === null ? `${id}:cancelled` : `${id}:selection:${name}`)();
              candidates.set(null);
            }}
          />
        ) : null}
      </View>
    );
  };

export const contributorDestinationDialogFixtures = contributorDestinationDialogStates.map((state) => [state.id, fixture(state)] as const);
