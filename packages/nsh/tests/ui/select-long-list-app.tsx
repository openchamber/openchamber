import { mount, Text, View } from "nsh";

import { Select } from "../../src/ui/select";

const options = Array.from({ length: 200 }, (_, index) => ({ value: `${index}`, title: index === 150 ? "America/Argentina/ComodRivadavia" : `Zone ${index}` }));

mount(() => (
  <View class="flex-1 items-center bg-background">
    <Select label="Zone" testID="zone" options={options} value="0" />
    <Select label="Fit" testID="fit" options={options} value="0" fitContent />
    <Select label="Short" testID="short" options={options.slice(145, 151)} value="145" />
    <Select label="Details" testID="details" value="0"
      options={options.map((option, index) => ({ value: option.value, title: `Model ${index}`, rowText: index === 150 ? "Model 150 with-a-long-provider-name" : undefined }))}
      renderOption={(option) => <Text class="whitespace-nowrap">{option.rowText ?? option.title}</Text>} />
  </View>
));
