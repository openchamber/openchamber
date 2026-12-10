import { describe, expect, test } from "bun:test";
import { hasMarkdownMediaCredentials, isBareVideoUrl, isVideoSource, markdownMediaCopySource, markdownMediaFilename } from "@/components/chat/markdown/markdownVideo";
const sources = [
  "",
  "https://example.com/a.png",
  "https://example.com/a.png?oc_url_token=abc",
  "https://example.com/a.png?x=1&OC_CLIENT_TOKEN=abc",
  "https://example.com/a.png?oc_token=abc",
  "/api/fs/raw?path=%2Fa%2Fb.mp4&oc_client_token=t"
];

describe("hasMarkdownMediaCredentials / markdownMediaCopySource", () => {
  for (const source of sources) {
    test(`source ${JSON.stringify(source)}`, () => {
      expect(hasMarkdownMediaCredentials(source));
      expect(markdownMediaCopySource(source));
    });
  }
});

describe("markdownMediaFilename", () => {
  test("data url jpeg", () => {
    expect(markdownMediaFilename("data:image/jpeg;base64,AAAA"));
  });
  test("data url png with alt", () => {
    expect(markdownMediaFilename("DATA:image/png;base64,AAAA", "  Screenshot  "));
  });
  test("data url blank alt", () => {
    expect(markdownMediaFilename("data:image/svg+xml,<svg/>", "   "));
  });
  test("data url not an image", () => {
    expect(markdownMediaFilename("data:text/plain,hello"));
  });
  test("plain url", () => {
    expect(markdownMediaFilename("https://example.com/dir/photo.png?x=1#frag"));
  });
  test("encoded name", () => {
    expect(markdownMediaFilename("https://example.com/%D1%84%D0%BE%D1%82%D0%BE%20one.png"));
  });
  test("bad encoding", () => {
    expect(markdownMediaFilename("https://example.com/100%.png"));
  });
  test("windows path", () => {
    expect(markdownMediaFilename("C:\\Users\\me\\Pictures\\cat.jpg"));
  });
  test("trailing slash", () => {
    expect(markdownMediaFilename("https://example.com/dir/"));
  });
  test("empty source uses alt", () => {
    expect(markdownMediaFilename("", "alt text"));
    expect(markdownMediaFilename(""));
  });
  test("only query", () => {
    expect(markdownMediaFilename("?a=b", "fallback"));
  });
});

describe("isVideoSource", () => {
  const cases = [
    ["https://x.com/a.mp4"],
    ["https://x.com/a.MOV?t=1"],
    ["https://x.com/a.webm#t=3"],
    ["https://x.com/a.m4v"],
    ["https://x.com/a.mkv"],
    ["https://x.com/a.png", "clip.mp4"],
    ["https://x.com/a.png", " clip.webm "],
    ["https://x.com/a.png", "clip.gif"],
    ["https://x.com/my%20clip.mp4"],
    ["https://x.com/bad%.mp4"],
    ["C:\\videos\\clip.mov"],
    [""],
    ["mp4"]
  ];
  for (const [source, name] of cases) {
    test(`${JSON.stringify(source)} ${name ?? ""}`, () => {
      expect(name === undefined ? isVideoSource(source) : isVideoSource(source, name));
    });
  }
});

describe("isBareVideoUrl", () => {
  const urls = [
    "https://github.com/user-attachments/assets/1a2b-3c4d",
    "https://GITHUB.com/user-attachments/assets/abc_DEF",
    "https://github.com/user-attachments/assets/abc/def",
    "https://github.com/user-attachments/assets/abc?x=1",
    "http://example.com/v.mp4",
    "https://example.com/v.webm?x=1",
    "ftp://example.com/v.mp4",
    "/local/v.mp4",
    "https://example.com/page",
    ""
  ];
  for (const url of urls) {
    test(JSON.stringify(url), () => {
      expect(isBareVideoUrl(url));
    });
  }
});
