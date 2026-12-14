import { describe, expect, test } from "nsh/test";

import { announcementText, needsAnnouncement } from "../../src/ui/live-announcement";

describe("live announcements", () => {
  test("only iOS needs announcing: NSH speaks live regions everywhere else", () => {
    const platforms = ["android", "ios", "linux", "macos", "web", "windows"];
    expect(platforms.filter(needsAnnouncement)).toEqual(["ios"]);
  });

  test("an announcement joins the region's texts and drops empty ones", () => {
    expect(announcementText("Couldn't load usage", null, "  offline ", undefined, "")).toBe("Couldn't load usage offline");
  });
});
