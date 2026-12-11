import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

const packageDir = path.resolve(import.meta.dir, "../..");
const registryPath = path.join(packageDir, "shared-modules.json");

const ReportSchema = z.object({
  modules: z.array(z.object({ module: z.string(), verdict: z.enum(["passed", "failed", "reclassified"]), reason: z.string(), tests: z.array(z.string()), cases: z.number() })),
});
const RegistrySchema = z.object({
  known: z.record(z.string(), z.string()),
  hot: z.record(z.string(), z.string()),
  modules: z.record(z.string(), z.object({ tests: z.array(z.string()), cases: z.number() })),
});

const [reportPath, ...wanted] = process.argv.slice(2);
if (!reportPath || wanted.length === 0) {
  console.error("usage: bun tools/shared-ts/admit.ts <sweep report.json> <module under packages/ui/src>...");
  process.exit(2);
}

const report = ReportSchema.parse(JSON.parse(readFileSync(reportPath, "utf8")));
const registry = RegistrySchema.parse(JSON.parse(readFileSync(registryPath, "utf8")));
let failed = false;
for (const module of wanted) {
  const verdict = report.modules.find((entry) => entry.module === module);
  if (!verdict) {
    console.error(`${module}: not in ${reportPath}`);
    failed = true;
    continue;
  }
  if (verdict.verdict !== "passed") {
    console.error(`${module}: ${verdict.verdict} (${verdict.reason}); not admitted`);
    failed = true;
    continue;
  }
  registry.modules[module] = { tests: verdict.tests, cases: verdict.cases };
  console.log(`${module}: admitted (${verdict.cases} cases)`);
}
const modules = Object.fromEntries(Object.entries(registry.modules).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(registryPath, `${JSON.stringify({ known: registry.known, hot: registry.hot, modules }, null, 2)}\n`);
process.exit(failed ? 1 : 0);
