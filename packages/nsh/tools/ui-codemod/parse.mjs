import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SyntaxKind } from "typescript/unstable/ast";
import { skipTrivia } from "typescript/unstable/ast/scanner";
import { API } from "typescript/unstable/sync";

export { SyntaxKind };
export function parseFiles(files) {
  const work = mkdtempSync(path.join(tmpdir(), "ui-codemod-"));
  const config = path.join(work, "tsconfig.json");
  writeFileSync(config, JSON.stringify({
    compilerOptions: { jsx: "preserve", noResolve: true, noLib: true, types: [], allowImportingTsExtensions: true, noEmit: true, allowJs: true },
    files: files.map((file) => path.resolve(file))
  }));
  const api = new API({ cwd: work });
  try {
    const project = api.updateSnapshot({ openProject: config }).getProjects()[0];
    const parsed = new Map;
    for (const name of project.program.getSourceFileNames()) {
      const sourceFile = project.program.getSourceFile(name);
      if (sourceFile)
        parsed.set(path.resolve(name), { file: path.resolve(name), sourceFile, text: sourceFile.text });
    }
    return parsed;
  } finally {
    api.close();
    rmSync(work, { recursive: true, force: true });
  }
}
export const start = (text, node) => skipTrivia(text, node.pos);
export const source = (text, node) => text.slice(start(text, node), node.end);
export const kind = (node) => SyntaxKind[node.kind];
export function children(node) {
  const out = [];
  node.forEachChild((child) => {
    out.push(child);
  });
  return out;
}
export function walk(node, visit) {
  if (visit(node) === false)
    return;
  node.forEachChild((child) => {
    walk(child, visit);
  });
}
