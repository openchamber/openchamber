export function isOverviewFeatureAvailable() {
  const flag = process.env.OPENCHAMBER_OVERVIEW_ENABLED;
  return typeof flag === 'string' && /^(1|true|yes|on)$/i.test(flag.trim());
}
