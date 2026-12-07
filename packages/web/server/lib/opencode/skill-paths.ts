import fs from 'fs';
import path from 'path';
import os from 'os';
import { SKILL_DIR, OPENCODE_CONFIG_DIR } from './config-files.js';
import { pathExists } from './skill-files.js';

export function ensureProjectSkillDir(workingDirectory: string) {
  const projectSkillDir = path.join(workingDirectory, '.opencode', 'skills');
  if (!fs.existsSync(projectSkillDir)) {
    fs.mkdirSync(projectSkillDir, { recursive: true });
  }
  return projectSkillDir;
}

export function getProjectSkillDir(workingDirectory: string, skillName: string) {
  const pluralPath = path.join(workingDirectory, '.opencode', 'skills', skillName);
  const legacyPath = path.join(workingDirectory, '.opencode', 'skill', skillName);
  if (fs.existsSync(legacyPath) && !fs.existsSync(pluralPath)) return legacyPath;
  return pluralPath;
}

export async function getProjectSkillPath(workingDirectory: string, skillName: string) {
  const pluralPath = path.join(workingDirectory, '.opencode', 'skills', skillName, 'SKILL.md');
  const legacyPath = path.join(workingDirectory, '.opencode', 'skill', skillName, 'SKILL.md');
  if (await pathExists(legacyPath) && !(await pathExists(pluralPath))) return legacyPath;
  return pluralPath;
}

export function getUserSkillDir(skillName: string) {
  const pluralPath = path.join(SKILL_DIR, skillName);
  const legacyPath = path.join(OPENCODE_CONFIG_DIR, 'skill', skillName);
  if (fs.existsSync(legacyPath) && !fs.existsSync(pluralPath)) return legacyPath;
  return pluralPath;
}

export async function getUserSkillPath(skillName: string) {
  const pluralPath = path.join(SKILL_DIR, skillName, 'SKILL.md');
  const legacyPath = path.join(OPENCODE_CONFIG_DIR, 'skill', skillName, 'SKILL.md');
  if (await pathExists(legacyPath) && !(await pathExists(pluralPath))) return legacyPath;
  return pluralPath;
}

export function getClaudeSkillDir(workingDirectory: string, skillName: string) {
  return path.join(workingDirectory, '.claude', 'skills', skillName);
}

export function getClaudeSkillPath(workingDirectory: string, skillName: string) {
  return path.join(getClaudeSkillDir(workingDirectory, skillName), 'SKILL.md');
}

export function getUserClaudeSkillDir(skillName: string) {
  return path.join(os.homedir(), '.claude', 'skills', skillName);
}

export function getUserClaudeSkillPath(skillName: string) {
  return path.join(getUserClaudeSkillDir(skillName), 'SKILL.md');
}

export function getUserAgentsSkillDir(skillName: string) {
  return path.join(os.homedir(), '.agents', 'skills', skillName);
}

export function getUserAgentsSkillPath(skillName: string) {
  return path.join(getUserAgentsSkillDir(skillName), 'SKILL.md');
}

export function getProjectAgentsSkillDir(workingDirectory: string, skillName: string) {
  return path.join(workingDirectory, '.agents', 'skills', skillName);
}

export function getProjectAgentsSkillPath(workingDirectory: string, skillName: string) {
  return path.join(getProjectAgentsSkillDir(workingDirectory, skillName), 'SKILL.md');
}
