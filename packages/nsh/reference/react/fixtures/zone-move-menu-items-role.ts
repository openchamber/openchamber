const url = new URL(location.href);
if (url.searchParams.get("unit") === "zone-move-menu-items-detached") {
  url.searchParams.set("contextWindow", "fixture-zone");
  history.replaceState(history.state, "", url);
}
