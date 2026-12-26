import { Fragment } from "react";
import { createRoot } from "react-dom/client";

import "@/styles/katex-css";
import "@/index.css";
import { CSSVariableGenerator } from "@/lib/theme/cssGenerator";
import { getDefaultTheme } from "@/lib/theme/themes";

import { unitsInApp } from "./app-units";
import { fixtures } from "./fixtures";

const params = new URLSearchParams(location.search);
const dark = params.get("scheme") === "dark";
new CSSVariableGenerator().apply(getDefaultTheme(dark));
document.documentElement.style.colorScheme = dark ? "dark" : "light";

const unit = params.get("unit") ?? "";
const Fixture = fixtures.get(unit);
const App = unitsInApp.has(unit) ? (await import("./app-providers")).AppProviders : Fragment;
const root = document.getElementById("fixture");
if (root) {
  createRoot(root).render(Fixture ? <App><Fixture /></App> : <p>{`unknown unit: ${unit}`}</p>);
}
