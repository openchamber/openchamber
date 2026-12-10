import { describe, expect, test } from "bun:test";
import { formulaFromOpenDocument, formulaToOpenDocument, shiftFormula, shiftSheetReferences, shiftSpan } from "@/components/views/files/previews/workbook/formulaText";

describe("shiftFormula", () => {
  test("empty formula", () => {
    expect(shiftFormula("", 1, 1));
  });
  test("relative reference moves", () => {
    expect(shiftFormula("=A1+B2", 1, 1));
  });
  test("absolute parts stay", () => {
    expect(shiftFormula("=$A$1+$A1+A$1", 2, 3));
  });
  test("range", () => {
    expect(shiftFormula("=SUM(A1:B10)", 5, 0));
  });
  test("whole-column range", () => {
    expect(shiftFormula("=SUM(A:C)", 0, 2));
  });
  test("whole-column range with locks", () => {
    expect(shiftFormula("=SUM($A:C)", 0, 1));
  });
  test("strings are untouched", () => {
    expect(shiftFormula(`="A1"&A1&'B2'!C3`, 1, 0));
  });
  test("escaped quotes in string", () => {
    expect(shiftFormula('="say ""A1"""&A1', 1, 1));
  });
  test("function names are not references", () => {
    expect(shiftFormula("=LOG10(A1)+ATAN2(B1,C1)", 1, 0));
  });
  test("moving above row 1 keeps the reference", () => {
    expect(shiftFormula("=A1", -1, 0));
  });
  test("moving left of column A keeps the reference", () => {
    expect(shiftFormula("=A1", 0, -1));
  });
  test("column rollover Z to AA and AZ to BA", () => {
    expect([shiftFormula("=Z1", 0, 1), shiftFormula("=AZ1", 0, 1), shiftFormula("=ZZ1", 0, 1)]);
  });
  test("negative shift", () => {
    expect(shiftFormula("=C5+D10", -2, -1));
  });
  test("sheet-qualified and dotted names", () => {
    expect(shiftFormula("=Sheet1!A1+x.A1+_A1", 1, 1));
  });
  test("lowercase is not a reference", () => {
    expect(shiftFormula("=a1+A1", 1, 0));
  });
  test("row number at the seven-digit limit", () => {
    expect([shiftFormula("=A9999999", 1, 0), shiftFormula("=A12345678", 1, 0)]);
  });
  test("no change", () => {
    expect(shiftFormula("=A1*2", 0, 0));
  });
});

describe("shiftSpan", () => {
  test("insert before span", () => {
    expect(shiftSpan(5, 8, 2, 1));
  });
  test("insert at span start", () => {
    expect(shiftSpan(5, 8, 5, 1));
  });
  test("insert inside span", () => {
    expect(shiftSpan(5, 8, 6, 1));
  });
  test("insert after span", () => {
    expect(shiftSpan(5, 8, 9, 1));
  });
  test("insert at span end", () => {
    expect(shiftSpan(5, 8, 8, 1));
  });
  test("delete before span", () => {
    expect(shiftSpan(5, 8, 2, -1));
  });
  test("delete at span start", () => {
    expect(shiftSpan(5, 8, 5, -1));
  });
  test("delete inside span", () => {
    expect(shiftSpan(5, 8, 7, -1));
  });
  test("delete the only line", () => {
    expect(shiftSpan(4, 4, 4, -1));
  });
  test("delete after span", () => {
    expect(shiftSpan(5, 8, 10, -1));
  });
  test("single line insert at it", () => {
    expect(shiftSpan(4, 4, 4, 1));
  });
});

describe("shiftSheetReferences", () => {
  const rowInsert = { sheet: "Data", axis: "row", at: 3, delta: 1 };
  const rowDelete = { sheet: "Data", axis: "row", at: 3, delta: -1 };
  const columnInsert = { sheet: "Data", axis: "column", at: 1, delta: 1 };
  const columnDelete = { sheet: "Data", axis: "column", at: 1, delta: -1 };
  test("own sheet row insert", () => {
    expect(shiftSheetReferences("=A1+A3+A5", rowInsert, true));
  });
  test("other sheet unqualified unchanged", () => {
    expect(shiftSheetReferences("=A1+A3+A5", rowInsert, false));
  });
  test("qualified reference to target sheet", () => {
    expect(shiftSheetReferences("=Data!A5+Other!A5+data!B4", rowInsert, false));
  });
  test("quoted sheet name", () => {
    expect(shiftSheetReferences("='Data'!A5+'My ''Data'''!A5", { ...rowInsert, sheet: "My 'Data'" }, false));
  });
  test("deleted row becomes #REF!", () => {
    expect(shiftSheetReferences("=A3+A4+A2", rowDelete, true));
  });
  test("range spanning deleted row shrinks", () => {
    expect(shiftSheetReferences("=SUM(A1:A10)", rowDelete, true));
  });
  test("single-row range deleted", () => {
    expect(shiftSheetReferences("=SUM(A3:A3)", rowDelete, true));
  });
  test("column insert", () => {
    expect(shiftSheetReferences("=A1+B1+C1+$B$2", columnInsert, true));
  });
  test("column delete", () => {
    expect(shiftSheetReferences("=A1+B1+C1", columnDelete, true));
  });
  test("whole-column and whole-row ranges", () => {
    expect([shiftSheetReferences("=SUM(B:D)", columnInsert, true), shiftSheetReferences("=SUM(2:5)", rowInsert, true)]);
  });
  test("whole-column range under a row shift is unchanged", () => {
    expect(shiftSheetReferences("=SUM(B:D)", rowInsert, true));
  });
  test("strings are untouched", () => {
    expect(shiftSheetReferences('="A5"&A5', rowInsert, true));
  });
  test("function call names are not references", () => {
    expect(shiftSheetReferences("=LOG10(A5)", rowInsert, true));
  });
  test("Unicode sheet name", () => {
    expect(shiftSheetReferences("=Дані!A5+A5", { ...rowInsert, sheet: "дані" }, false));
  });
  test("empty formula", () => {
    expect(shiftSheetReferences("", rowInsert, true));
  });
});

describe("formulaFromOpenDocument", () => {
  test("simple sum", () => {
    expect(formulaFromOpenDocument("of:=SUM([.A1:.B2])"));
  });
  test("plain equals prefix", () => {
    expect(formulaFromOpenDocument("=[.A1]+[.B1]"));
  });
  test("no prefix", () => {
    expect(formulaFromOpenDocument("[.A1]*2"));
  });
  test("sheet reference", () => {
    expect(formulaFromOpenDocument("of:=[$Sheet2.A1]+[Sheet3.$B$2]"));
  });
  test("separators become commas", () => {
    expect(formulaFromOpenDocument("of:=IF([.A1]>0;1;2)"));
  });
  test("semicolons inside strings stay", () => {
    expect(formulaFromOpenDocument('of:=CONCAT("a;b";[.A1])'));
  });
  test("cross-sheet range", () => {
    expect(formulaFromOpenDocument("of:=SUM([$Data.A1:.A10])"));
  });
  test("empty", () => {
    expect(formulaFromOpenDocument(""));
  });
});

describe("formulaToOpenDocument", () => {
  test("simple", () => {
    expect(formulaToOpenDocument("=SUM(A1:B2)"));
  });
  test("arguments", () => {
    expect(formulaToOpenDocument("IF(A1>0,1,2)"));
  });
  test("sheet references", () => {
    expect(formulaToOpenDocument("Sheet2!A1+'My Sheet'!$B$2:C3"));
  });
  test("strings untouched", () => {
    expect(formulaToOpenDocument('CONCAT("A1,B2",A1)'));
  });
  test("function names are not references", () => {
    expect(formulaToOpenDocument("LOG10(A1)"));
  });
  test("empty", () => {
    expect(formulaToOpenDocument(""));
  });
  test("round trip", () => {
    expect(formulaFromOpenDocument(formulaToOpenDocument("SUM(Data!A1:A10,B2)")));
  });
});
