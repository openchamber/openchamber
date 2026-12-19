import fs from 'fs';
import path from 'path';
import { parseMdFile } from './markdown-files.js';
import { isRecord, isString } from '../shared/object-guards.js';

interface AgentFile {
  id: string;
  path: string;
}

export function declaredAgentName(filePath: string): string | null {
  let frontmatter;
  try {
    ({ frontmatter } = parseMdFile(filePath));
  } catch {
    return null;
  }
  return isRecord(frontmatter) && isString(frontmatter.name) && frontmatter.name ? frontmatter.name : null;
}

export function fileDefinesAgent(filePath: string, agentName: string): boolean {
  return fs.existsSync(filePath) && (declaredAgentName(filePath) ?? agentName) === agentName;
}

export function listAgentFiles(dir: string, prefix = '', parents: readonly string[] = []): AgentFile[] {
  let entries;
  let realDir;
  try {
    realDir = fs.realpathSync(dir);
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  if (parents.includes(realDir)) return [];
  const files: AgentFile[] = [];
  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    const isLink = entry.isSymbolicLink();
    if (entry.name.endsWith('.md') && (entry.isFile() || (isLink && fs.existsSync(entryPath) && fs.statSync(entryPath).isFile()))) {
      files.push({ id: declaredAgentName(entryPath) ?? `${prefix}${entry.name.slice(0, -3)}`, path: entryPath });
    } else if (entry.isDirectory() || isLink) {
      files.push(...listAgentFiles(entryPath, `${prefix}${entry.name}/`, [...parents, realDir]));
    }
  }
  return files.sort((a, b) => (a.path < b.path ? 1 : -1));
}

export function findAgentFile(dirs: readonly string[], agentName: string): string | null {
  for (const dir of dirs) {
    const file = listAgentFiles(dir).find(({ id }) => id === agentName);
    if (file) return file.path;
  }
  return null;
}
