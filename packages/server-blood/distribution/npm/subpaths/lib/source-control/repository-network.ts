export function changeRequestNetworkTarget<Member, Target>(
  network: readonly Member[] | null | undefined,
  target: Target,
  isTarget: (member: Member, target: Target) => boolean,
) {
  return Array.isArray(network) ? network.find(member => isTarget(member, target)) ?? null : null;
}
