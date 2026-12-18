import { View } from "nsh";

function Title(props: { label: string }) {
  return <View testID={props.label} />;
}

export default function App(props: { title: string }) {
  return <Title label={props.title} />;
}
