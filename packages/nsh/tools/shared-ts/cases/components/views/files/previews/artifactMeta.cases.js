import { describe, expect, test } from "bun:test";
import { formatArtifactDimensions, formatArtifactDuration, formatArtifactSize } from "@/components/views/files/previews/artifactMeta";

describe("formatArtifactSize", () => {
  test("null and invalid", () => {
    expect([null, Number.NaN, Number.POSITIVE_INFINITY, -1].map((value) => formatArtifactSize(value)));
  });
  test("bytes", () => {
    expect([0, 1, 512, 1023].map(formatArtifactSize));
  });
  test("kilobytes", () => {
    expect([1024, 1536, 10 * 1024 - 1, 10 * 1024, 1024 * 1023].map(formatArtifactSize));
  });
  test("megabytes", () => {
    expect([1024 ** 2, 1.25 * 1024 ** 2, 15 * 1024 ** 2, 1024 ** 3 - 1].map(formatArtifactSize));
  });
  test("gigabytes and beyond", () => {
    expect([1024 ** 3, 9.95 * 1024 ** 3, 1024 ** 4, 5 * 1024 ** 5].map(formatArtifactSize));
  });
  test("fractional bytes", () => {
    expect(formatArtifactSize(0.5));
  });
});

describe("formatArtifactDuration", () => {
  test("null and invalid", () => {
    expect([null, Number.NaN, Number.NEGATIVE_INFINITY, -0.1].map((value) => formatArtifactDuration(value)));
  });
  test("under a minute", () => {
    expect([0, 0.4, 0.5, 5, 59, 59.6].map(formatArtifactDuration));
  });
  test("minutes", () => {
    expect([60, 61, 599, 3599].map(formatArtifactDuration));
  });
  test("hours", () => {
    expect([3600, 3661, 36000 + 59, 100 * 3600].map(formatArtifactDuration));
  });
});

describe("formatArtifactDimensions", () => {
  test("null", () => {
    expect(formatArtifactDimensions(null));
  });
  test("ordinary", () => {
    expect(formatArtifactDimensions({ width: 1920, height: 1080 }));
  });
  test("zero or negative side", () => {
    expect([{ width: 0, height: 10 }, { width: 10, height: 0 }, { width: -1, height: 5 }].map(formatArtifactDimensions));
  });
  test("fractional", () => {
    expect(formatArtifactDimensions({ width: 0.5, height: 2.25 }));
  });
});
