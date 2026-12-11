// why: searchGuestMentions and resolveGuestMention go through runtimeFetch to the OpenChamber server; with no server their answer depends on how each runtime fails a relative fetch, so only guestsOfferMentions is covered.
import { describe, expect, test } from "bun:test";
import * as m from "@/lib/guests/mentions";

const guest = (extra) => ({ id: "g", name: "G", icon: "i", mentions: true, capabilities: { requested: ["read"], granted: ["read"] }, ...extra });

describe("lib/guests/mentions", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("guestsOfferMentions", () => {
    const paths = ["/repo/app"];
    expect([
      m.guestsOfferMentions([], paths),
      m.guestsOfferMentions([guest()], paths),
      m.guestsOfferMentions([guest()], []),
      m.guestsOfferMentions([guest({ mentions: undefined })], paths),
      m.guestsOfferMentions([guest({ enabled: false })], paths),
      m.guestsOfferMentions([guest({ capabilities: { requested: ["read", "write"], granted: ["read"] } })], paths),
      m.guestsOfferMentions([guest({ folders: ["/repo"] })], paths),
      m.guestsOfferMentions([guest({ folders: ["/other"] })], paths),
      m.guestsOfferMentions([guest({ folders: ["/other"] })], []),
      m.guestsOfferMentions([guest({ folders: [] })], paths),
      m.guestsOfferMentions([guest({ enabled: false }), guest({ id: "h" })], paths),
    ]);
  });
});
