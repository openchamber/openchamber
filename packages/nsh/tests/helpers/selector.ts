/** A leading slash starts an NSH regex, including in a role's accessible name. */
export function literal(value: string) {
  if (!value.startsWith("/")) return value;
  return `/^${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("/", "\\x2f")}$/`;
}
