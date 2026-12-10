import { Text, View } from "nsh";

import { Card, CardContent, CardHeader, CardTitle } from "../../src/ui/card";
import { cardContent } from "../../src/ui/card.states";

export function CardFixture() {
  return (
    <View testID="fixture" class="w-[360px] gap-4 p-4 bg-background text-foreground antialiased">
      <Card testID="card">
        <CardHeader testID="card-header">
          <CardTitle testID="card-title" label={cardContent.title} />
        </CardHeader>
        <CardContent testID="card-content">
          <Text testID="card-body" class="text-[16px] leading-[24px] text-muted-foreground">
            {cardContent.body}
          </Text>
        </CardContent>
      </Card>
      <Card testID="card-bare">
        <CardContent testID="card-bare-content">
          <Text testID="card-bare-body" class="text-[16px] leading-[24px]">
            {cardContent.bare}
          </Text>
        </CardContent>
      </Card>
    </View>
  );
}
