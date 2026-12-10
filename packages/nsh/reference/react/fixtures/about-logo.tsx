import { AboutLogo } from "@/components/ui/AboutLogo";
import { LogoProviders } from "./openchamber-logo";

export function AboutLogoFixture() {
  return (
    <LogoProviders>
      <div className="flex items-start gap-4" style={{ padding: 64 }}>
        <div data-testid="logo"><AboutLogo /></div>
        <div data-testid="logo-small"><AboutLogo size={32} /></div>
      </div>
    </LogoProviders>
  );
}
