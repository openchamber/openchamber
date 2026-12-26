import { ServerSwitch } from "openchamber-native";

const behindSsh = { number: 4, key: "ssh", host: "far", server: "https://runtime.example.test", files: "http://own-port.test", auth: false, ssh: true, leaving: false };
ServerSwitch.connection = async () => () => behindSsh;

await import("./connected-runtime-app");
