import { describe, expect, test } from "bun:test";
import * as m from "@/lib/received-pages/link";

const id = "AbCdEfGhIjKlMnOpQrSt_-";
const key = "kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkZ9_";
const url = `https://share.example.com/p/${id}#${key}`;

describe("lib/received-pages/link", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("withoutShareLinkKeys", () => {
    expect([
      m.withoutShareLinkKeys(""),
      m.withoutShareLinkKeys("no links here"),
      m.withoutShareLinkKeys("see " + url + " now"),
      m.withoutShareLinkKeys(`http://local:3000/p/${id}#${key}`),
      m.withoutShareLinkKeys(url + "x"),
      m.withoutShareLinkKeys(`https://a/p/${id}#short`),
      m.withoutShareLinkKeys(`https://a/p/${id.slice(1)}#${key}`),
      m.withoutShareLinkKeys(url + " and " + url.replace("share.", "b.")),
      m.withoutShareLinkKeys("(" + url + ")"),
    ]);
  });
  test("findShareLink", () => {
    const bases = ["https://share.example.com", "https://other.example.com/base"];
    expect([
      m.findShareLink(url, []),
      m.findShareLink("no link", bases),
      m.findShareLink("open " + url + " please", bases),
      m.findShareLink(`https://other.example.com/base/p/${id}#${key}`, bases),
      m.findShareLink(`https://unknown.example.com/p/${id}#${key} then ${url}`, bases),
      m.findShareLink(`http://share.example.com/p/${id}#${key}`, bases),
      m.findShareLink(url + "Z", bases),
      m.findShareLink(`https://share.example.com:8443/p/${id}#${key}`, ["https://share.example.com:8443"]),
    ]);
  });
});
