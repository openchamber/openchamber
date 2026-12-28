import { version } from "../../../web/package.json";

Object.defineProperty(globalThis, "__APP_VERSION__", { value: version, configurable: true });
