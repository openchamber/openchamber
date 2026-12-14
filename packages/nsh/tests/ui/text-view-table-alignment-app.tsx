import { mount, View } from "nsh";
import { TextView } from "nsh/base";

const wideHeader = "A heading with words that span several lines";
const wideBody = "A body cell with enough words to wrap onto multiple lines";
const table = `| Header | ${wideHeader} |\n| --- | --- |\n| Brief | ${wideBody} |`;

mount(() => (
  <View style={{ width: 240 }}>
    <TextView markdown={table} />
  </View>
));
