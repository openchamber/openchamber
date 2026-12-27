import { mount, signal, Text, View } from "nsh";
import { TextView } from "nsh/base";

const ARABIC = "| الفحص | النتيجة | ملاحظات |\n| --- | --- | --- |\n| التقارير | مراجعة | تحقق من التقرير بحثا عن التسميات الناقصة والأوصاف الطويلة والمساحة الكافية |";
const ENGLISH = "| Check | Result | Notes |\n| --- | --- | --- |\n| Reports | Review | Check the report for missing labels, long descriptions and enough space to read it |";

const width = signal(420);

mount(() => (
  <View>
    <View style={{ flexDirection: "row" }}>
      {[420, 260, 340].map((next) => (
        <View testID={`width-${next}`} onPress={() => { width.set(next); }}><Text>{next}</Text></View>
      ))}
    </View>
    <View testID="arabic" style={{ width: width() }}><TextView markdown={ARABIC} tableCellWrap={false} /></View>
    <View testID="english" style={{ width: width() }}><TextView markdown={ENGLISH} tableCellWrap={false} /></View>
  </View>
));
