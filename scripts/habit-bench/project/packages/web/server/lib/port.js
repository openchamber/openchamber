/** The port from a setting or environment variable, or the default when the value is unusable. */
export const parsePort = (value, fallback = 3000) => {
  const port = Number.parseInt(value, 10);
  return Number.isInteger(port) && port > 0 ? port : fallback;
};
