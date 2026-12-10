import { describe, expect, test } from "bun:test";
import { DOCUMENT_DATA_URL, isDocumentVersions } from "@/components/views/files/documentVersions";

describe("DOCUMENT_DATA_URL", () => {
  test("source and flags", () => {
    expect([DOCUMENT_DATA_URL.source, DOCUMENT_DATA_URL.flags]);
  });
  test("matches", () => {
    expect([
      "data:application/pdf;base64,AAAA",
      "data:;base64,",
      "data:text/plain,hello",
      "DATA:application/pdf;base64,AAAA",
      " data:application/pdf;base64,AAAA",
      "data:application/pdf;charset=utf-8;base64,AA",
      "data:a,b;base64,AA",
      ""
    ].map((value) => DOCUMENT_DATA_URL.test(value)));
  });
});

describe("isDocumentVersions", () => {
  test("both plain text", () => {
    expect(isDocumentVersions("hello", "world"));
  });
  test("original is a document", () => {
    expect(isDocumentVersions("data:application/pdf;base64,AAAA", ""));
  });
  test("modified is a document", () => {
    expect(isDocumentVersions("", "data:application/vnd.openxmlformats;base64,UEsDBA=="));
  });
  test("both documents", () => {
    expect(isDocumentVersions("data:x;base64,A", "data:y;base64,B"));
  });
  test("non-base64 data URLs", () => {
    expect(isDocumentVersions("data:text/plain,a", "data:text/plain,b"));
  });
  test("both empty", () => {
    expect(isDocumentVersions("", ""));
  });
});
