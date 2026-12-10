import { View } from "nsh";
import { AboutLogo } from "../../src/ui/about-logo/about-logo";

export function AboutLogoFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 p-16 bg-background">
      <AboutLogo testID="logo" />
      <AboutLogo testID="logo-small" size={32} />
    </View>
  );
}
