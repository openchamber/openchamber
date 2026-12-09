import { createRoot } from "react-dom/client";

import "@/index.css";
import { CSSVariableGenerator } from "@/lib/theme/cssGenerator";
import { getDefaultTheme } from "@/lib/theme/themes";

import { fixtures } from "./fixtures";

const params = new URLSearchParams(location.search);
const dark = params.get("scheme") === "dark";
new CSSVariableGenerator().apply(getDefaultTheme(dark));
document.documentElement.style.colorScheme = dark ? "dark" : "light";

const unit = params.get("unit") ?? "";
const Fixture = fixtures.get(unit);
const root = document.getElementById("fixture");
if (root) {
  createRoot(root).render(Fixture ? <Fixture /> : <p>{`unknown unit: ${unit}`}</p>);
}
