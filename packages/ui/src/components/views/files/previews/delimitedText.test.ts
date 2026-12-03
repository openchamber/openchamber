import { describe, expect, test } from 'bun:test';

import { parseDelimitedText, setDelimitedField, setDelimitedFields, shiftDelimitedColumn, shiftDelimitedRow } from './delimitedText';
import { resolveDelimiter } from './tableDelimiter';

describe('parseDelimitedText', () => {
  test('splits a plain CSV into a header and rows, ignoring the trailing newline', () => {
    const table = parseDelimitedText('name,age\nAda,36\nLinus,54\n', ',');
    expect(table.header).toEqual(['name', 'age']);
    expect(table.rows).toEqual([['Ada', '36'], ['Linus', '54']]);
    expect(table.totalRows).toBe(2);
    expect(table.columnCount).toBe(2);
    expect(table.truncated).toBe(false);
  });

  test('keeps delimiters, newlines and doubled quotes inside quoted fields', () => {
    const table = parseDelimitedText('id,note\r\n1,"a, b"\r\n2,"line one\nline two"\r\n3,"say ""hi"""\r\n', ',');
    expect(table.rows).toEqual([['1', 'a, b'], ['2', 'line one\nline two'], ['3', 'say "hi"']]);
  });

  test('reads TSV by path and a UTF-8 BOM does not leak into the first header', () => {
    expect(resolveDelimiter('/x/data.tsv', 'a\tb\n1\t2\n')).toBe('\t');
    expect(resolveDelimiter('/x/data.CSV', 'a,b\n1,2\n')).toBe(',');
    const table = parseDelimitedText('﻿a\tb\n1\t2\n', '\t');
    expect(table.header).toEqual(['a', 'b']);
    expect(table.rows).toEqual([['1', '2']]);
  });

  test('counts every row but keeps only the capped ones', () => {
    const lines = ['n', ...Array.from({ length: 10 }, (_, index) => String(index))];
    const table = parseDelimitedText(lines.join('\n'), ',', 4);
    expect(table.rows).toHaveLength(4);
    expect(table.totalRows).toBe(10);
    expect(table.truncated).toBe(true);
  });

  test('a ragged file reports the widest row and an empty file has no columns', () => {
    expect(parseDelimitedText('a,b\n1,2,3\n', ',').columnCount).toBe(3);
    const file = 'a,b\n1,2\n3,4,5\n';
    expect(parseDelimitedText(file, ',', 1)).toMatchObject({ columnCount: 2, dataColumnCount: 3, totalRows: 2, rows: [['1', '2']] });
    expect(parseDelimitedText(setDelimitedField(file, ',', 1, 0, '9'), ',', 1)).toMatchObject({ columnCount: 2, dataColumnCount: 3, totalRows: 2 });
    const wideTail = `a,b\n1,2\n${Array.from({ length: 10_000 }, () => 'x').join(',')}`;
    expect(parseDelimitedText(wideTail, ',', 1)).toMatchObject({ columnCount: 2, dataColumnCount: 10_000, rows: [['1', '2']] });
    expect(parseDelimitedText('', ',')).toEqual({ header: [], rows: [], totalRows: 0, columnCount: 0, dataColumnCount: 0, truncated: false });
  });
});

describe('resolveDelimiter', () => {
  const semicolonExport = 'company;email;note\nExample Ltd;info@example.com;Accounting\nAnother Ltd;office@example.org;Payroll\n';

  test('reads a semicolon export as semicolon, so its columns survive', () => {
    const delimiter = resolveDelimiter('/x/export.csv', semicolonExport);
    expect(delimiter).toBe(';');
    expect(parseDelimitedText(semicolonExport, delimiter).columnCount).toBe(3);
    expect(parseDelimitedText(semicolonExport, delimiter).header).toEqual(['company', 'email', 'note']);
  });

  test('a comma file whose text holds semicolons stays comma-delimited', () => {
    expect(resolveDelimiter('/x/data.csv', 'company,note\nExample Ltd,Accounting;Payroll\n')).toBe(',');
  });

  test('a semicolon file whose text holds commas keeps its columns', () => {
    const file = 'company;note\nExample Ltd, Inc;Accounting\n';
    expect(resolveDelimiter('/x/data.csv', file)).toBe(';');
  });

  test('semicolons inside quoted fields do not make a comma file semicolon-delimited', () => {
    expect(resolveDelimiter('/x/data.csv', 'id,note\n1,"a; b"\n2,"c; d"\n')).toBe(',');
  });

  test('a .tsv path stays tab-delimited whatever its text holds', () => {
    expect(resolveDelimiter('/x/data.tsv', 'a\tb\n1,2\t3,4\n')).toBe('\t');
  });

  test('a single-column file keeps the comma default', () => {
    expect(resolveDelimiter('/x/data.csv', 'name\nAda\nLinus\n')).toBe(',');
  });

  test('a tab-separated file saved under .csv is read by its content', () => {
    expect(resolveDelimiter('/x/data.csv', 'a\tb\n1\t2\n')).toBe('\t');
  });

  test('a comma file with a missing trailing field stays comma-delimited', () => {
    const file = 'id,note\n1,hello\n2\n';
    expect(resolveDelimiter('/x/data.csv', file)).toBe(',');
    expect(parseDelimitedText(file, ',').rows).toEqual([['1', 'hello'], ['2']]);
  });

  test('records a stray semicolon leaves whole do not outvote a ragged comma file', () => {
    expect(resolveDelimiter('/x/data.csv', 'id,note\n1,hello\n2\n3,good;bye\n4\n')).toBe(',');
  });

  test('a separator whose split puts a quote inside a field loses to one that reads the quotes', () => {
    const file = 'id,"note",tag;group;level;rank\n1,"memo",a;b;c;d\n';
    expect(resolveDelimiter('/x/data.csv', file)).toBe(',');
    expect(parseDelimitedText(file, ',').header).toEqual(['id', 'note', 'tag;group;level;rank']);
  });

  test('a semicolon file with a quoted comma header is read as semicolon', () => {
    expect(resolveDelimiter('/x/data.csv', 'id;"label, title"\n1;alpha,one\n2;beta,two\n')).toBe(';');
  });
});

describe('setDelimitedField', () => {
  test('replaces one field and keeps every other byte', () => {
    const file = '﻿a,"b, q"\r\n1,"x ""y"""\r\n\r\n3,4';
    expect(setDelimitedField(file, ',', 1, 0, '9')).toBe('﻿a,"b, q"\r\n9,"x ""y"""\r\n\r\n3,4');
    expect(setDelimitedField(file, ',', 1, 1, 'z')).toBe('﻿a,"b, q"\r\n1,z\r\n\r\n3,4');
    expect(setDelimitedField(file, ',', 2, 1, '5')).toBe('﻿a,"b, q"\r\n1,"x ""y"""\r\n\r\n3,5');
  });

  test('quotes what needs it', () => {
    expect(setDelimitedField('a,b\n', ',', 0, 1, 'x,"y"')).toBe('a,"x,""y"""\n');
  });

  test('adds a missing column and a new row', () => {
    expect(setDelimitedField('a,b\n1\n', ',', 1, 2, 'c')).toBe('a,b\n1,,c\n');
    expect(setDelimitedField('a,b\n1,2\n', ',', 2, 1, 'n')).toBe('a,b\n1,2\n,n\n');
    expect(setDelimitedField('a\tb', '\t', 1, 0, 'n')).toBe('a\tb\nn\n');
  });

  test('reads back through the parser', () => {
    const edited = setDelimitedField('name,note\nAda,"line one\nline two"\n', ',', 1, 1, 'new\nvalue');
    expect(parseDelimitedText(edited, ',').rows).toEqual([['Ada', 'new\nvalue']]);
  });

  test('emptying a one-column row keeps the row', () => {
    const emptied = setDelimitedField('h\na\nb\nc\n', ',', 1, 0, '');
    expect(parseDelimitedText(setDelimitedField(emptied, ',', 2, 0, ''), ',').rows).toEqual([[''], [''], ['c']]);
  });

  test('many cells at once, in row and column order, write what one cell at a time writes', () => {
    const files = ['﻿a,"b, q"\r\n1,"x ""y"""\r\n\r\n3,4', 'h\na\nb\nc\n', 'a,b\n1\n2,3', 'a\tb'];
    const cells = [
      { record: 0, column: 1, value: '' }, { record: 1, column: 0, value: 'x,"y"' }, { record: 1, column: 3, value: 'pad' },
      { record: 2, column: 0, value: '' }, { record: 3, column: 1, value: 'line\nbreak' }, { record: 6, column: 1, value: 'new' },
    ];
    for (const file of files) {
      const delimiter = file.includes('\t') ? '\t' : ',';
      const oneByOne = cells.reduce((text, cell) => setDelimitedField(text, delimiter, cell.record, cell.column, cell.value), file);
      expect(setDelimitedFields(file, delimiter, cells)).toBe(oneByOne);
    }
  });
});

describe('rows and columns of a delimited file', () => {
  const file = 'a,b\r\n1,"x,y"\r\n\r\n3,4\r\n';

  test('a row goes in or out and the rest stays as it was', () => {
    expect(shiftDelimitedRow(file, ',', 1, 1)).toBe('a,b\r\n,\r\n1,"x,y"\r\n\r\n3,4\r\n');
    expect(shiftDelimitedRow(file, ',', 1, -1)).toBe('a,b\r\n\r\n3,4\r\n');
    expect(parseDelimitedText(shiftDelimitedRow('a\nb\n', ',', 1, 1), ',').rows).toEqual([[''], ['b']]);
  });

  test('a column goes in or out of every row', () => {
    expect(shiftDelimitedColumn(file, ',', 1, 1)).toBe('a,,b\r\n1,,"x,y"\r\n\r\n3,,4\r\n');
    expect(shiftDelimitedColumn(file, ',', 1, -1)).toBe('a\r\n1\r\n\r\n3\r\n');
    expect(shiftDelimitedColumn(file, ',', 0, -1)).toBe('b\r\n"x,y"\r\n\r\n4\r\n');
    expect(shiftDelimitedColumn('a,b\n1\n', ',', 1, 1)).toBe('a,,b\n1,\n');
  });
});
