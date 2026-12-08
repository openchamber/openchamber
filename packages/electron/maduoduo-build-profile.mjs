import fs from 'node:fs';
import path from 'node:path';

export const MADUODUO_BUILD_PROFILE_IDS = ['internal', 'customer', 'channel'];

export const DEFAULT_MADUODUO_BUILD_PROFILE_ID = 'internal';

export const isMaduoduoBuildProfileId = (value) => (
  MADUODUO_BUILD_PROFILE_IDS.includes(String(value || '').trim())
);

export const resolveMaduoduoBuildProfileId = (value) => (
  isMaduoduoBuildProfileId(value) ? String(value).trim() : DEFAULT_MADUODUO_BUILD_PROFILE_ID
);

export const readMaduoduoBuildProfileId = ({
  webDistDir,
  isPackaged = true,
  env = process.env,
  readFile = fs.readFileSync,
} = {}) => {
  const envProfile = String(env.MADUODUO_BUILD_PROFILE || '').trim();
  if (isMaduoduoBuildProfileId(envProfile)) return envProfile;
  if (!isPackaged || !webDistDir) return DEFAULT_MADUODUO_BUILD_PROFILE_ID;
  try {
    const profile = JSON.parse(readFile(path.join(webDistDir, 'build-profile.json'), 'utf8'));
    return resolveMaduoduoBuildProfileId(profile?.id);
  } catch {
    return DEFAULT_MADUODUO_BUILD_PROFILE_ID;
  }
};
