import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { cardContent } from "../../../src/ui/card.states";

export function CardFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: 16, width: 360 }}>
      <Card data-testid="card">
        <CardHeader data-testid="card-header">
          <CardTitle data-testid="card-title">{cardContent.title}</CardTitle>
        </CardHeader>
        <CardContent data-testid="card-content">
          <p data-testid="card-body" className="typography-ui text-muted-foreground">{cardContent.body}</p>
        </CardContent>
      </Card>
      <Card data-testid="card-bare">
        <CardContent data-testid="card-bare-content">
          <p data-testid="card-bare-body" className="typography-ui">{cardContent.bare}</p>
        </CardContent>
      </Card>
    </div>
  );
}
