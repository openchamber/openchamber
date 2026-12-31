export function bunVersionRunsBunPty(version?: string | null) {
  const [major, minor] = (version ?? '').split('.');
  return !version?.startsWith('1.4.0-') &&
    (Number(major) > 1 || (Number(major) === 1 && Number(minor) >= 4));
}
