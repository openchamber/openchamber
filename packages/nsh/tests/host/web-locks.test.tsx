import "../../src/host/install";

import { expect, test } from "nsh/test";

test("navigator has no Web Locks, and the page's sessionStorage is its own store", () => {
  expect("locks" in navigator).toBe(false);
  expect(navigator.locks).toBe(undefined);
  sessionStorage.setItem("web-locks.probe", "page");
  expect(sessionStorage.getItem("web-locks.probe")).toBe("page");
  expect(localStorage.getItem("web-locks.probe")).toBe(null);
  sessionStorage.removeItem("web-locks.probe");
});
