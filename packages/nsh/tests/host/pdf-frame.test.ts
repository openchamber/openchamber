import { describe, expect, test } from "nsh/test";

import { pdfPage } from "../../src/host/pdf-frame";

const PDF = "data:application/pdf;base64,JVBERi0xLjQK";

describe("the page around an attached PDF", () => {
  test("the PDF stands in a frame of the page under its own name", () => {
    expect(pdfPage(PDF, "plan.pdf")).toContain(`<iframe title="plan.pdf" src="${PDF}"></iframe>`);
  });

  test("a file name cannot add markup to the page", () => {
    const page = pdfPage(PDF, '"><script>alert(1)</script>') ?? "";
    expect(page).not.toContain("<script>");
    expect(page).toContain('title="&quot;>&lt;script>alert(1)&lt;/script>"');
  });

  test("any other address is left to the viewer as it is", () => {
    for (const src of ["http://127.0.0.1:4100/api/fs/raw?path=a.pdf", "blob:http://127.0.0.1:4100/x", "data:text/html;base64,eA=="]) {
      expect(pdfPage(src, "plan.pdf")).toBeUndefined();
    }
  });
});
