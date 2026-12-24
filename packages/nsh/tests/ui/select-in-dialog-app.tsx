import { mount, View } from "nsh";

import { Dialog, DialogContent } from "../../src/ui/dialog/dialog";
import { Select } from "../../src/ui/select";

const options = Array.from({ length: 40 }, (_, index) => ({ value: `${index}`, title: `Font ${index}` }));

mount(() => (
  <View class="flex-1 bg-background">
    <Select label="Page" testID="page" options={options} value="0" />
    <Dialog open>
      <DialogContent testID="dialog" class="h-[300px]">
        <Select label="Dialog" testID="inside" options={options} value="0" />
        <Select label="Body" testID="body" options={options} value="0" portalToBody />
      </DialogContent>
    </Dialog>
  </View>
));
