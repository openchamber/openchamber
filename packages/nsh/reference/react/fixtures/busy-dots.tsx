import { BusyDots } from "@/components/ui/busy-dots";

export function BusyDotsFixture() {
  return (
    <div style={{ padding: 16 }}>
      <p data-testid="line" className="typography-ui-label text-muted-foreground">
        Working<BusyDots />
      </p>
    </div>
  );
}
