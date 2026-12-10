import { mock } from "bun:test";

import * as jsxRuntime from "../../src/state/hooks/jsx-runtime";
import * as react from "../../src/state/hooks/react";
import * as reactDom from "../../src/state/hooks/react-dom";
import * as reactDomClient from "../../src/state/hooks/react-dom-client";
import * as reactDomServer from "../../src/state/hooks/react-dom-server";

const layer: Record<string, Record<string, unknown>> = {
  react,
  "react/jsx-runtime": jsxRuntime,
  "react/jsx-dev-runtime": jsxRuntime,
  "react-dom": reactDom,
  "react-dom/client": reactDomClient,
  "react-dom/server": reactDomServer,
};

for (const [specifier, exports] of Object.entries(layer)) mock.module(specifier, () => exports);
