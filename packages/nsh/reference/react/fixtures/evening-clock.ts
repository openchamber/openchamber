if (new URLSearchParams(location.search).get("unit")?.startsWith("scheduled-tasks-dialog")) {
  const now = new Date(2026, 11, 23, 18, 15).getTime();
  Date.now = () => now;
}
