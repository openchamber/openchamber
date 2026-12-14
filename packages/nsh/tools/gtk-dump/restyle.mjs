import fs from "node:fs";
import { restylePieces } from "./runs.mjs";

const [input, output] = process.argv.slice(2);
if (!input || !output || input === output) throw new Error("usage: restyle.mjs <gtk.layout.json> <out.json>");
const layout = JSON.parse(fs.readFileSync(input, "utf8"));
const changed = restylePieces(layout);
fs.writeFileSync(output, JSON.stringify(layout));
console.log(`${output}: ${changed} pieces restyled`);
