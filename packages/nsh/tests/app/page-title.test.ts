import { expect, test } from "nsh/test";

import { pageTitle } from "../../src/app/connection/page-title";

test("the browser tab is named after the open project", () => {
  expect(pageTitle("relay-desk", null)).toBe("relay-desk | OpenChamber");
  expect(pageTitle("relay-desk", "Context panel")).toBe("relay-desk | Context panel | OpenChamber");
  expect(pageTitle(null, null)).toBe("OpenChamber");
  expect(pageTitle(" ", null)).toBe("OpenChamber");
});
