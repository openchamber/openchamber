import { GUEST_BLOCK_RESERVED_NAMES } from '@openchamber/sdk';
import { describe, expect, test } from 'bun:test';
import { NO_EXTENSION_BLOCKS, collectExtensionBlocks, blockDecisions, blockFields, blockNode, cardDecision, decisionTitles, blockProps, noteSlot, parseUiBlock, startingValues, type BlockValue, type UiBlockParse } from './catalog';
import { STRAY_QUOTE_ERROR } from './strayQuote';

const program = `root = Stack([note, flow])
note = Callout("Routers rewrite **MAC** addresses", "info")
flow = Steps([{title: "App"}, {title: "TCP", status: "done"}], "row")
`;

const childrenOf = (root: BlockValue) => blockProps.Stack.parse(blockNode.parse(root).props).children.map((child) => blockNode.parse(child));

describe('parseUiBlock', () => {
  test('a complete program yields its tree', () => {
    const parsed = parseUiBlock(program, true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    expect(childrenOf(parsed.root).map((child) => child.typeName)).toEqual(['Callout', 'Steps']);
  });

  test('a streaming prefix renders what has arrived', () => {
    expect(parseUiBlock(program.slice(0, 70), false).kind).toBe('ready');
  });

  test('a finished block with a wrong prop is invalid, with the parser message', () => {
    const parsed = parseUiBlock('root = Stack([Text(1)])', true);
    if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind}`);
    expect(parsed.errors.join('\n')).toContain('expects string');
  });

  test('a finished block that references an undefined name is invalid', () => {
    expect(parseUiBlock('root = Stack([missing])', true).kind).toBe('invalid');
  });

  test('built-in expressions are evaluated once the block is complete', () => {
    const parsed = parseUiBlock('root = Stack([Text("a" + "b")])', true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    const [text] = childrenOf(parsed.root);
    expect(blockProps.Text.parse(text.props).markdown).toBe('ab');
  });

  test('a block without a Stack root is invalid once complete', () => {
    expect(parseUiBlock('root = Text("x")', true).kind).toBe('invalid');
  });

  test('a closed fence cut mid-statement is invalid, never a block with a missing value', () => {
    expect(parseUiBlock('root = Stack([KeyValue([{label: "Budget", value:', true).kind).toBe('invalid');
  });

  test('an element written as an object literal is invalid', () => {
    expect(parseUiBlock('root = Stack([{type: "element", typeName: "Text"}])', true).kind).toBe('invalid');
  });

  test('a chart series must carry one value per label', () => {
    expect(parseUiBlock('root = Stack([Heatmap(["a", "b"], [Series("s", [10])])])', true).kind).toBe('invalid');
    expect(parseUiBlock('root = Stack([Gantt([{label:"Backwards",start:5,end:2}])])', true).kind).toBe('invalid');
    expect(parseUiBlock('root = Stack([BarChart(["a", "b"], [Series("s", [10])])])', true).kind).toBe('invalid');
    expect(parseUiBlock('root = Stack([BarChart(["a", "b"], [Series("s", [10, 20])])])', true).kind).toBe('ready');
  });

  test('a key in a call is reported as a named argument, alone', () => {
    const errorsOf = (source: string) => {
      const parsed = parseUiBlock(source, true);
      if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind}`);
      return parsed.errors;
    };
    expect(errorsOf('root = Stack([c])\nc = Choice("a", [{label: "A"}], label: "Pick one")')).toEqual(["Named arguments aren't supported: pass label by position"]);
    expect(errorsOf('root = Stack([Badge(label: "x",\n  tone: "info")])')).toEqual(["Named arguments aren't supported: pass label, tone by position"]);
    expect(errorsOf('root = Stack([Slider("b", 0, 10, step: 5)])')).toEqual(["Named arguments aren't supported: pass step by position"]);
    expect(errorsOf('root = Stack([Badge("x", "info", tone: "error")])')).toEqual(["Named arguments aren't supported: pass tone by position"]);
  });

  test('reply recovery preserves all values exactly as in a positional block', () => {
    const chart = 'BarChart(["A","B"],[Series("S",[-3.5,null])])';
    const cases = [
      [`root = ${chart}`, `root = Stack([${chart}])`],
      [chart, `root = Stack([${chart}])`],
      [`chart = ${chart}`, `chart = ${chart}\nroot = Stack([chart])`],
      ['root = Stack([Text("kept"), Badge("x", tone: "info")])', 'root = Stack([Text("kept"), Badge("x","info")])'],
      ['root = Stack([Card("Title",Text("Item"))])', 'root = Stack([Card("Title",[Text("Item")])])'],
      ['root = Stack([Card("Title",item)])\nitem = Text("Item")', 'root = Stack([Card("Title",[item])])\nitem = Text("Item")'],
      ['root = Stack([Card("Title",item)])\nitem = alias\nalias = Text("Item")', 'root = Stack([Card("Title",[item])])\nitem = alias\nalias = Text("Item")'],
      ['root = Stack([LineChart(["x"],s)])\ns = data\ndata = Series("X",[0])', 'root = Stack([LineChart(["x"],[s])])\ns = data\ndata = Series("X",[0])'],
      ['root = Stack([LineChart(["x"],s)])\ns = Series("X",[0])', 'root = Stack([LineChart(["x"],[s])])\ns = Series("X",[0])'],
      ['root = BarChart(series: Series(values:[-3.5,null], name:"S"), # data\n labels:["A","B"])', `root = Stack([${chart}])`],
      ['root = Stack([Steps([{title:"Run "build" first",status:"done"}])])', 'root = Stack([Steps([{title:"Run \\"build\\" first",status:"done"}])])'],
      ['root = Stack([Steps([{title:"Run "build"."}], direction:"row")])', 'root = Stack([Steps([{title:"Run \\"build\\"."}], "row")])'],
      ['root = Stack([Card(children: Text("label: a, # // ]"), title:"Title")])', 'root = Stack([Card("Title",[Text("label: a, # // ]")])])'],
    ];
    for (const [broken, fixed] of cases) {
      const expected = parseUiBlock(fixed, true);
      expect(expected.kind).toBe('ready');
      expect(parseUiBlock(broken, true, true)).toEqual(expected);
    }
  });

  test('recovery never invents values, chooses between duplicates or rewrites forms', () => {
    for (const body of [
      'Badge(label:"A",label:"B")', 'Badge("A",label:"B")', 'Badge(label:"A","info")',
      'Badge(text:"A")', 'Callout("A", title:"B")', 'BarChart(["A","B"],Series("s",[1]))',
      'Card("Title",Series("s",[1]))', 'Card("Title",Button("Go"))', 'Card("Title",missing)',
      'Steps([{title:"Run "build" first"}]), Button("OK")',
    ]) {
      const result = parseUiBlock(`root = Stack([${body}])`, true, true);
      expect(result.kind === 'invalid' || (result.kind === 'ready' && result.dropped.length > 0)).toBe(true);
    }
  });

  test('a form with a key stays invalid in a reply and names the key', () => {
    expect(parseUiBlock('root = Stack([Choice("a", ["x"], label: "Pick")])', true, true)).toEqual({ kind: 'invalid', errors: ["Named arguments aren't supported: pass label by position"] });
  });

  test('ambiguous object quotes cannot silently truncate steps or selectable answers', () => {
    for (const body of ['Steps([{title:"Run, "build" first"}])', 'Choice("q",[{label:"Run, "build" first"},"Other"])']) {
      expect(parseUiBlock(`root = Stack([${body}])`, true, true)).toEqual({ kind: 'invalid', errors: [STRAY_QUOTE_ERROR] });
    }
  });

  test('a key the parser never read keeps the real error', () => {
    expect(parseUiBlock('root = Stack([\n  // see Foo(bar, baz: 1)\n  missing\n])', true)).toEqual({ kind: 'invalid', errors: ['Undefined names: missing'] });
    expect(parseUiBlock('Here is a form (simple, style: plain)\nroot = Stack([missing])', true)).toEqual({ kind: 'invalid', errors: ['Undefined names: missing'] });
  });

  test('a wrong closing bracket does not turn an object key into a named argument', () => {
    const parsed = parseUiBlock('root = Stack([Choice("a", {label: "A"), description: "x"})])', true);
    if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind}`);
    expect(parsed.errors.join('\n')).not.toContain('Named arguments');
  });

  test('object keys, strings and ternaries are not named arguments', () => {
    expect(parseUiBlock('root = Stack([missing, Choice("a", [{label: "A"}], "Pick one")])', true)).toEqual({ kind: 'invalid', errors: ['Undefined names: missing'] });
    expect(parseUiBlock('root = Stack([missing, Text("a, label: b")])', true)).toEqual({ kind: 'invalid', errors: ['Undefined names: missing'] });
    expect(parseUiBlock('root = Stack([missing, Text(x ? y : "z")])', true)).toEqual({ kind: 'invalid', errors: ['Undefined names: missing, x, y'] });
    expect(parseUiBlock('root = Stack([Text("a", "b")])', true)).toEqual({ kind: 'invalid', errors: ['Text: Text takes 1 arg(s), got 2 (1 excess dropped)'] });
  });

  test('a quote that ends a string early is named in place of the errors it caused', () => {
    const leftOpen = 'root = Stack([a])\na = Text("ein „X". Das war so.")';
    const cut = { kind: 'invalid', errors: [STRAY_QUOTE_ERROR] } as const;
    expect(parseUiBlock(leftOpen, true)).toEqual(cut);
    expect(parseUiBlock(leftOpen, true, true)).toEqual(cut);
    expect(parseUiBlock('root = Stack([Text("Das „X" und „Y" gut")])', true)).toEqual(cut);
    expect(parseUiBlock('root = Stack([c])\nc = Choice("q", ["Use "fast" mode", "Other"])', true, true)).toEqual(cut);
    expect(parseUiBlock('root = Stack([c])\nc = Choice("When?", ["Wait "5 minutes" then retry", "Now"])', true)).toEqual(cut);
    expect(parseUiBlock('root = Stack([Text("Use "a", "b" or c")])', true)).toEqual(cut);
    expect(parseUiBlock('root = Stack([Text("Open "#7500" now")])', true)).toEqual(cut);
    expect(parseUiBlock('root = Stack([Text("Open "https://a.dev/b" now")])', true)).toEqual(cut);
    const parsed = parseUiBlock('root = Stack([Text("Keep, "Drop" now"), Badge("draft", "info")])', true, true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    expect(parsed.dropped).toEqual([STRAY_QUOTE_ERROR]);
  });

  test('reply text keeps ASCII quotes touching Han characters and the entire suffix', () => {
    for (const term of ['包裹真名', '内置被跳过', '非发布构件', '接口只做加法', '坐标拼出的合成文件名']) {
      const text = `整条线上只有"${term}"带平台信息, ...`;
      const source = `root = Stack([Callout("${text}")])`;
      const expected = parseUiBlock(`root = Stack([Callout(${JSON.stringify(text)})])`, true);
      expect(expected.kind).toBe('ready');
      expect(parseUiBlock(source, true, true)).toEqual(expected);
      expect(parseUiBlock(source, true).kind).toBe('invalid');
    }
  });

  test('a missing closing quote on a step title key preserves every title and description', () => {
    const items = ['生存服 B', '创建 ConnectedPlayer', '检查连接归属'].map((title) => `{"title:"${title}",markdown:"..."}`);
    for (const list of [...items, items.join(',')]) {
      const source = `root = Stack([Steps([${list}])])`;
      const expected = parseUiBlock(source.replaceAll('"title:', '"title":'), true);
      expect(expected.kind).toBe('ready');
      expect(parseUiBlock(source, true, true)).toEqual(expected);
      expect(parseUiBlock(source, true).kind).toBe('invalid');
    }
    for (const body of [
      'Steps([{"title:"生存服 B",title:"other"}])',
      'Steps([{"title:"生存服 B",markdown:"..."}]), Button("OK")',
    ]) {
      expect(parseUiBlock(`root = Stack([${body}])`, true, true).kind).toBe('invalid');
    }
    const cut = parseUiBlock('root = Stack([Steps([{"title:"生存服 B}])])', true, true);
    expect(cut).toMatchObject({ dropped: expect.arrayContaining([expect.stringContaining('missing required field')]) });
  });

  test('finished replies recover quoted labels and series without changing the chart data', () => {
    for (const chart of ['LineChart', 'BarChart', 'Heatmap']) {
      const source = `root = Stack([chart])\nchart = ${chart}(["Team "Альфа" today","Feb"], [Series("Plan "A"",[3,5])])`;
      const expected = parseUiBlock(source.replace('"Альфа"', '\\"Альфа\\"').replace('"A"', '\\"A\\"'), true);
      expect(expected.kind).toBe('ready');
      expect(parseUiBlock(source, true, true)).toEqual(expected);
      expect(parseUiBlock(source, true).kind).toBe('invalid');
    }
  });

  test('ambiguous separators and interactive replies keep their diagnostics', () => {
    expect(parseUiBlock('root = Stack([Text("Keep, "Drop" now")])', true, true)).toMatchObject({ dropped: [STRAY_QUOTE_ERROR] });
    expect(parseUiBlock('root = Stack([Text("Press "Save" now"), Button("OK")])', true, true)).toEqual({ kind: 'invalid', errors: [STRAY_QUOTE_ERROR] });
  });

  test('an error the quote did not cause stays, on a page and under a partial reply', () => {
    const excess = 'Text: Text takes 1 arg(s), got 2 (1 excess dropped)';
    const problems = (source: string) => {
      const page = parseUiBlock(source, true);
      const reply = parseUiBlock(source, true, true);
      if (page.kind !== 'invalid' || reply.kind !== 'ready') throw new Error(`got ${page.kind} and ${reply.kind}`);
      return [page.errors, reply.dropped];
    };
    const unrelated = 'root = Stack([Badge("x" tone), Text("one", "two")])\ntone = "info"';
    expect(problems(unrelated)).toEqual([[excess], [excess]]);
    const both = [STRAY_QUOTE_ERROR, excess];
    expect(problems('root = Stack([Text("Press "Save" now"), Text("one", "two")])')).toEqual([both, both]);
    expect(problems('root = Stack([Text("Press "Save" now", "extra"), Badge("ok")])')).toEqual([both, both]);
    for (const found of problems('root = Stack([Badge("x"missing), Ghost("y"), Text("ok")])')) {
      expect(found).not.toContain(STRAY_QUOTE_ERROR);
      expect(found).toContain('Undefined names: missing');
      expect(found.join()).toContain('Unknown component "Ghost"');
    }
    expect(parseUiBlock('root = Stack([Text("Press "Save" now"), missing])', true)).toEqual({ kind: 'invalid', errors: [STRAY_QUOTE_ERROR, 'Undefined names: missing'] });
  });

  test('quotes that fit another mistake keep the parser error', () => {
    const errors = (source: string) => {
      const parsed = parseUiBlock(source, true);
      if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind}`);
      return parsed.errors;
    };
    const incomplete = 'The block ends in the middle of a statement';
    const missing = ['Undefined names: missing'];
    expect(errors("// Here's what we're showing\nroot = Stack([missing])")).toEqual(missing);
    expect(errors('root = Stack([a, b, missing]) // here\'s the plan\na = Text("x")\nb = Text("It\'s fine")')).toEqual(missing);
    expect(errors('root = Stack([Text("fine"), # the "old" one\nText("x")# the "new" one\n, missing])')).toEqual(missing);
    expect(errors('Here is the "Save" form\nroot = Stack([missing])')).toEqual(missing);
    expect(errors('root = Stack([Badge("x" missing)])')).toEqual(missing);
    expect(errors('root = Stack([Badge("x" missing, "y")])')).not.toContain(STRAY_QUOTE_ERROR);
    expect(errors('root = Stack([missing, Text("say \\"hi\\" now")])')).toEqual(missing);
    expect(errors('root = Stack([Input("email", label: "Email" placeholder: "you")])')).toEqual(["Named arguments aren't supported: pass label by position"]);
    expect(errors('root = Stack([Text("Hello)])')).toEqual([incomplete]);
    expect(errors('root = Stack([Text("Hello), b])\nb = Text("Hi there")')).not.toContain(STRAY_QUOTE_ERROR);
    expect(errors('root = Stack([c])\nc = Choice("q", ["Keep", Move", "Drop"])')).not.toContain(STRAY_QUOTE_ERROR);
  });

  test('a closing parenthesis missing where a line ends is put back, and the block draws as if it were there', () => {
    const repairs = [
      ['root = Stack([c])\nc = Card("Example", [Text("Hello")]', 'root = Stack([c])\nc = Card("Example", [Text("Hello")])'],
      ['root = Stack([a, q]\na = Text("Plan (5 chunks)")\nq = Choice("pick", ["A", "B"], "Which?")', 'root = Stack([a, q])\na = Text("Plan (5 chunks)")\nq = Choice("pick", ["A", "B"], "Which?")'],
      ['root = Stack([a, b]\na = Text("x"\nb = Text("y")', 'root = Stack([a, b])\na = Text("x")\nb = Text("y")'],
      ['root = Stack([q]\nq = Choice("id", ["A", "B"],\n  "Which?")', 'root = Stack([q])\nq = Choice("id", ["A", "B"],\n  "Which?")'],
      ['root = Stack([a])\na = Text(body\nbody = "Plan"', 'root = Stack([a])\na = Text(body)\nbody = "Plan"'],
      ['root = Stack([b] // pick from these\nb = Text("x")', 'root = Stack([b]) // pick from these\nb = Text("x")'],
      ['root = Stack([Text("x")] # the list', 'root = Stack([Text("x")]) # the list'],
    ];
    for (const [broken, intended] of repairs) {
      const expected = parseUiBlock(intended, true);
      expect(expected.kind).toBe('ready');
      expect(parseUiBlock(broken, true)).toEqual(expected);
      expect(parseUiBlock(broken, true, true)).toEqual(expected);
    }
  });

  test('a missing parenthesis with more than one reading, or a cut value, stays an error', () => {
    const incomplete = 'The block ends in the middle of a statement';
    const ambiguous = [
      'root = (Stack([Text("fine")])',
      'root = Stack([a])\na = Text("first"\n+ "second"',
      'root = Stack([a, b)\na = Text("x")\nb = Text("y")',
      'root = Stack([a,\nb = Text("x")',
      'root = Stack([a\nb = Text("x")',
      'root = Stack([a])\na = Choice("q", ["A"],',
      'root = Stack([a])\na = Text("first" +',
      'root = Stack([a])\na = Progress("Files", 3',
      'root = Stack([s])\ns = Slider("count", 1, 3\n',
      'root = Stack([q])\nq = Choice("target", [{label: "Delete "production" database"}]',
      'root = Stack([Text("The plan',
      'root = Stack([Text("Hello)])',
    ];
    for (const source of ambiguous) {
      for (const salvage of [false, true]) {
        const parsed = parseUiBlock(source, true, salvage);
        if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind} for ${source}`);
        expect(parsed.errors).toContain(incomplete);
      }
    }
  });

  test('a missing parenthesis beside another mistake keeps the parser errors', () => {
    const parsed = parseUiBlock('root = Stack([a, missing]\na = Text("x")', true, true);
    if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind}`);
    expect(parsed.errors.join()).toContain('missing');
  });

  test('an unmatched closing delimiter is dropped, and the block draws as if it were not there', () => {
    const repairs = [
      [
        'root = Stack([scene])\nscene = Card("The test", [KeyValue([{label: "A", value: "1"}, {label: "B", value: "2"}]])])',
        'root = Stack([scene])\nscene = Card("The test", [KeyValue([{label: "A", value: "1"}, {label: "B", value: "2"}])])',
      ],
      [
        'root = Stack([t])\nt = Table(["A", "B"], [["1", "2"]]])',
        'root = Stack([t])\nt = Table(["A", "B"], [["1", "2"]])',
      ],
      [
        'root = Stack([gate])\ngate = Card("Acceptance gate", [Text("Pick one."), Choice("gate", ["A", "B"]], "Which gate?"), Button("Lock it in", "primary", "lock"), Button("Not yet", "secondary", "wait")])',
        'root = Stack([gate])\ngate = Card("Acceptance gate", [Text("Pick one."), Choice("gate", ["A", "B"], "Which gate?"), Button("Lock it in", "primary", "lock"), Button("Not yet", "secondary", "wait")])',
      ],
      [
        'root = Stack([c])\nc = Card("T", [Text("x")}])',
        'root = Stack([c])\nc = Card("T", [Text("x")])',
      ],
      [
        'root = Stack([k])\nk = KeyValue([{label: "A", value: "x"}]]] )',
        'root = Stack([k])\nk = KeyValue([{label: "A", value: "x"}])',
      ],
    ];
    for (const [broken, intended] of repairs) {
      const expected = parseUiBlock(intended, true);
      expect(expected.kind).toBe('ready');
      expect(parseUiBlock(broken, true)).toEqual(expected);
      expect(parseUiBlock(broken, true, true)).toEqual(expected);
    }
  });

  test('unmatched closer recovery leaves strings, comments and quoted delimiters whole', () => {
    const repairs = [
      [
        'root = Stack([t, k])\nt = Text("closers ] ) } inside")\nk = KeyValue([{label: "A", value: "x"}]] )',
        'root = Stack([t, k])\nt = Text("closers ] ) } inside")\nk = KeyValue([{label: "A", value: "x"}])',
      ],
      [
        'root = Stack([t, k])\nt = Text("line 1\\nline 2 \\"quoted\\" ] )")\nk = KeyValue([{label: "A", value: "x"}]] )',
        'root = Stack([t, k])\nt = Text("line 1\\nline 2 \\"quoted\\" ] )")\nk = KeyValue([{label: "A", value: "x"}])',
      ],
      [
        'root = Stack([k, t]) // note ] )\n# another ] }\nk = KeyValue([{label: "A", value: "x"}]] ) # after ]\nt = Text("ok")',
        'root = Stack([k, t]) // note ] )\n# another ] }\nk = KeyValue([{label: "A", value: "x"}]) # after ]\nt = Text("ok")',
      ],
    ];
    for (const [broken, intended] of repairs) {
      const expected = parseUiBlock(intended, true);
      expect(expected.kind).toBe('ready');
      expect(parseUiBlock(broken, true)).toEqual(expected);
      expect(parseUiBlock(broken, true, true)).toEqual(expected);
    }
    const quoted = parseUiBlock(repairs[0][0], true);
    if (quoted.kind !== 'ready') throw new Error(`expected ready, got ${quoted.kind}`);
    expect(childrenOf(quoted.root).map((child) => child.typeName)).toEqual(['Text', 'KeyValue']);
    expect(blockProps.Text.parse(childrenOf(quoted.root)[0].props).markdown).toBe('closers ] ) } inside');
    const escaped = parseUiBlock(repairs[1][0], true);
    if (escaped.kind !== 'ready') throw new Error(`expected ready, got ${escaped.kind}`);
    expect(blockProps.Text.parse(childrenOf(escaped.root)[0].props).markdown).toBe('line 1\nline 2 "quoted" ] )');
    const comments = parseUiBlock(repairs[2][0], true);
    if (comments.kind !== 'ready') throw new Error(`expected ready, got ${comments.kind}`);
    expect(childrenOf(comments.root).map((child) => child.typeName)).toEqual(['KeyValue', 'Text']);
    expect(blockProps.KeyValue.parse(childrenOf(comments.root)[0].props).items).toEqual([{ label: 'A', value: 'x' }]);
    expect(blockProps.Text.parse(childrenOf(comments.root)[1].props).markdown).toBe('ok');
  });

  test('unmatched closer recovery keeps real diagnostics', () => {
    const invalid = [
      'root = Stack([s])\ns = Stat("CPU", 1]0)',
      'root = Stack([t])\nt = Text("a" /]/ "b")',
      'root = Stack([k])\nk = KeyValue([{label: "A", value: "x" ]])',
      'root = Stack([s])\ns = Stat("CPU"] )',
      'root = Stack([t])\nt = Text("a ] b)',
      'root = Stack([t])\nt = Text("hi"]',
      'root = Stack([a, b])\na = Text("x"]\nb = Text("y")',
    ];
    for (const source of invalid) {
      for (const salvage of [false, true]) {
        const parsed = parseUiBlock(source, true, salvage);
        if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind} for ${source}`);
        expect(parsed.errors.length).toBeGreaterThan(0);
      }
    }
    for (const source of ['root = Stack([t])\nt = Text("hello", "world")', 'root = Stack([t])\nt = Text("hello", null)']) {
      const extra = parseUiBlock(source, true, true);
      if (extra.kind !== 'ready') throw new Error(`expected ready, got ${extra.kind}`);
      expect(extra.dropped).toEqual(['Text: Text takes 1 arg(s), got 2 (1 excess dropped)']);
    }
    const undefinedName = parseUiBlock('root = Stack([t, missing])\nt = Card("T", [Text("x")]] )', true, true);
    if (undefinedName.kind !== 'ready') throw new Error(`expected ready, got ${undefinedName.kind}`);
    expect(undefinedName.dropped.join('\n')).toContain('Undefined names: missing');
    const undefinedPage = parseUiBlock('root = Stack([t, missing])\nt = Card("T", [Text("x")]] )', true);
    if (undefinedPage.kind !== 'invalid') throw new Error(`expected invalid, got ${undefinedPage.kind}`);
    expect(undefinedPage.errors.join('\n')).toContain('missing');
    const inString = parseUiBlock('root = Stack([t])\nt = Text("a ] b")', true);
    if (inString.kind !== 'ready') throw new Error(`expected ready, got ${inString.kind}`);
    expect(blockProps.Text.parse(childrenOf(inString.root)[0].props).markdown).toBe('a ] b');
  });

  test('unmatched closer recovery keeps unused definitions and leaves streaming prefixes alone', () => {
    const broken = 'root = Stack([k])\nk = KeyValue([{label: "A", value: "1"}]] )\nu = Text("never")';
    const intended = 'root = Stack([k])\nk = KeyValue([{label: "A", value: "1"}])\nu = Text("never")';
    expect(parseUiBlock(broken, true, true)).toEqual(parseUiBlock(intended, true, true));
    expect(parseUiBlock(broken, true)).toEqual(parseUiBlock(intended, true));
    const page = parseUiBlock(broken, true);
    if (page.kind !== 'ready') throw new Error(`expected ready, got ${page.kind}`);
    expect(page.unused).toEqual(['u']);
    const streamingSource = 'root = Stack([k])\nk = KeyValue([{label: "A", value: "1"}]]';
    const streaming = parseUiBlock(streamingSource, false, true);
    if (streaming.kind !== 'ready') throw new Error(`expected ready, got ${streaming.kind}`);
    expect(childrenOf(streaming.root)[0].partial).toBe(true);
    expect(parseUiBlock(streamingSource, true, true).kind).toBe('invalid');
  });

  test('Choice options take a label or a label with a description', () => {
    const parsed = parseUiBlock('root = Stack([Choice("plan", ["Keep", {label: "Move", description: "Moves the job to Monday"}])])', true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    expect(blockProps.Choice.parse(childrenOf(parsed.root)[0].props).options).toEqual(['Keep', { label: 'Move', description: 'Moves the job to Monday' }]);
  });

  test('a slider needs max above min, and a date its ISO shape', () => {
    expect(parseUiBlock('root = Stack([Slider("budget", 10, 5)])', true).kind).toBe('invalid');
    expect(parseUiBlock('root = Stack([DateInput("when", "When", true, "next Monday")])', true).kind).toBe('invalid');
    expect(parseUiBlock('root = Stack([DateInput("when", "When", true, "2026-11-09T09:00"), Slider("budget", 0, 100)])', true).kind).toBe('ready');
  });

  test('prefilled fields start as their answer reads: a time only when asked, a slider on a step it can stand on', () => {
    const parsed = parseUiBlock('root = Stack([Details("More", [DateInput("when", "", false, "2026-11-09T18:30"), DateInput("at", "", true, "2026-11-10")]), Slider("budget", 0, 50, "Budget", 5, 20), Slider("sessions", 1, 10, "", 2, 99), Slider("share", 0, 100, "", 10)])', true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    expect(blockFields(parsed.root)).toEqual([
      { name: 'when', label: 'when', initial: '2026-11-09' },
      { name: 'at', label: 'at', initial: '2026-11-10T09:00' },
      { name: 'budget', label: 'Budget', initial: '20' },
      { name: 'sessions', label: 'sessions', initial: '9' },
      { name: 'share', label: 'share', initial: '50' },
    ]);
  });

  test('a prefilled Choice starts on the options it names and an Input on its text; unknown labels drop out', () => {
    const parsed = parseUiBlock([
      'root = Stack([one, many, ghost, mixed, text, blank, old])',
      'one = Choice("one", ["A", {label: "B", description: "the second"}], "", false, "B")',
      'many = Choice("many", ["A", "B", "C"], "", true, ["C", "X", "A", "C"])',
      'ghost = Choice("ghost", ["A"], "", false, "Z")',
      'mixed = Choice("mixed", ["A", "B"], "", true, "B")',
      'text = Input("text", "", "", false, "draft reply")',
      'blank = Input("blank", "", "", false, "")',
      'old = Input("old", "Old", "hint", true)',
    ].join('\n'), true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${JSON.stringify(parsed)}`);
    expect(startingValues(blockFields(parsed.root))).toEqual({ one: 'B', many: ['C', 'A'], mixed: ['B'], text: 'draft reply' });
    expect(parseUiBlock('root = Stack([Choice("n", ["A"], "", false, 3)])', true).kind).toBe('invalid');
  });

  test('a node whose child slot is not a list is invalid, not a crash', () => {
    expect(parseUiBlock('root = Stack([{type: "element", typeName: "Card", props: {children: 1}}])', true).kind).toBe('invalid');
  });
});

describe('blockDecisions', () => {
  test('a titled card is one decision named by its title; elsewhere buttons that share a value are one', () => {
    const parsed = parseUiBlock([
      'root = Stack([a, b, c, go])',
      'a = Card("A", [Button("Yes", "primary", "#1: yes"), Button("No", "secondary", "#1: no")])',
      'b = Card("B", [Button("Yes", "primary"), Button("No", "secondary")])',
      'c = Card("", [Button("Yes", "primary", "#3"), Button("No", "secondary", "#3")])',
      'go = Button("Done")',
    ].join('\n'), true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    expect(blockDecisions(parsed.root)).toEqual(['A', 'B', '#3', '']);
  });

  test('cards that share a title fall back to their values instead of merging', () => {
    const parsed = parseUiBlock([
      'root = Stack([a, b])',
      'a = Card("Deploy", [Button("Yes", "primary", "#1"), Button("No", "secondary", "#1")])',
      'b = Card("Deploy", [Button("Yes", "primary", "#2"), Button("No", "secondary", "#2")])',
    ].join('\n'), true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    expect(blockDecisions(parsed.root)).toEqual(['#1', '#2']);
  });
});

describe('cardDecision', () => {
  const titled = (source: string) => {
    const parsed = parseUiBlock(`root = Stack([c])\nc = ${source}`, true);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    return blockProps.Stack.parse(blockNode.parse(parsed.root).props).children[0];
  };
  const cardDecisionOf = (source: string) => {
    const card = titled(source);
    return cardDecision(card, decisionTitles(card));
  };

  test('is the card title, whatever values its buttons carry, also inside a row', () => {
    expect(cardDecisionOf('Card("A", [Text("x"), Row([Button("Yes", "primary", "#1: yes"), Button("No", "secondary", "#1: no")])])')).toBe('A');
  });

  test('an untitled card is one decision only when its buttons share a value', () => {
    expect(cardDecisionOf('Card("", [Button("Yes", "primary", "#1"), Button("No", "secondary", "#1")])')).toBe('#1');
    expect(cardDecisionOf('Card("", [Button("Yes", "primary", "#1"), Button("No", "secondary", "#2")])')).toBeNull();
  });

  test('is null for a card with a field or no buttons', () => {
    expect(cardDecisionOf('Card("A", [Input("why"), Button("Yes", "primary", "#1")])')).toBeNull();
    expect(cardDecisionOf('Card("A", [Text("x")])')).toBeNull();
  });
});

describe('catalog additions', () => {
  test('a series may leave a point empty with null', () => {
    expect(parseUiBlock('root = Stack([LineChart(["a", "b", "c"], [Series("s", [1, null, 3])])])', true).kind).toBe('ready');
  });

  test('stat, progress and a blocked step parse', () => {
    expect(parseUiBlock([
      'root = Stack([Stat("Installs", 48210, "+12%", "success"), Progress("Budget", 87), Steps([{title: "Review", status: "blocked"}])])',
    ].join('\n'), true).kind).toBe('ready');
  });

  test('a card with an empty title parses', () => {
    expect(parseUiBlock('root = Stack([Card("", [Text("no title")])])', true).kind).toBe('ready');
  });
});

describe('a reply salvaging a block', () => {
  const salvaged = (...lines: string[]) => parseUiBlock(lines.join('\n'), true, true);
  const childNames = (parsed: UiBlockParse) => (parsed.kind === 'ready'
    ? (blockProps.Stack.parse(blockNode.parse(parsed.root).props).children).map((child) => blockNode.parse(child).typeName)
    : parsed.kind);
  const dropped = (parsed: UiBlockParse) => (parsed.kind === 'ready' ? parsed.dropped : parsed.kind);

  test('draws what is sound and names what it lost', () => {
    const parsed = salvaged(
      'root = Stack([chart, note])',
      'chart = BarChart(["a", "b"], [Series("s", [1, 2])])',
      'note = Callout()',
    );
    expect(childNames(parsed)).toEqual(['BarChart']);
    expect(String(dropped(parsed))).toContain('Callout');
  });

  const survives: [string, string[]][] = [
    ['an undefined name', ['root = Stack([a, gone])', 'a = Badge("ok")']],
    ['an unknown component', ['root = Stack([a, b])', 'a = Badge("ok")', 'b = Pie("x")']],
    ['a chart with the wrong number of values', ['root = Stack([a, b])', 'a = Badge("ok")', 'b = BarChart(["x", "y"], [Series("s", [1])])']],
  ];
  for (const [name, lines] of survives) {
    test(`survives ${name}`, () => {
      const parsed = salvaged(...lines);
      expect(childNames(parsed)).toEqual(['Badge']);
      expect(dropped(parsed)).toHaveLength(1);
    });
  }

  test('draws a block whose strings or comments only name a form component', () => {
    for (const text of ['a = Text("Press Button( to continue")', "a = Text('Pick Choice(one)')", 'a = Text("ok") # no Button( here']) {
      const parsed = salvaged('root = Stack([a, b])', text, 'b = Pie("x")');
      expect(childNames(parsed)).toEqual(['Text']);
      expect(dropped(parsed)).toHaveLength(1);
    }
  });

  test('draws the text and the table when a string holds a fence and a form name', () => {
    const parsed = salvaged(
      'root = Stack([note, t, chart])',
      'note = Text("Wrap it in ``` and press Button( to continue")',
      't = Table(["Name", "Count"], [["alpha", 1], ["beta", 2]])',
      'chart = Pie("x")',
    );
    expect(childNames(parsed)).toEqual(['Text', 'Table']);
    expect(dropped(parsed)).toHaveLength(1);
  });

  test('draws the text and the table when a multiline string holds a fence and a form name', () => {
    const parsed = salvaged(
      'root = Stack([note, t, chart])',
      'note = Text("Run it like this:',
      '```',
      'Button(',
      '```")',
      't = Table(["Name", "Count"], [["alpha", 1], ["beta", 2]])',
      'chart = Pie("x")',
    );
    expect(childNames(parsed)).toEqual(['Text', 'Table']);
    expect(dropped(parsed)).toHaveLength(1);
  });

  test('an unused name leaves nothing dropped and is named under the block', () => {
    const parsed = salvaged('root = Stack([a])', 'a = Badge("ok")', 'b = Badge("left out")');
    expect(childNames(parsed)).toEqual(['Badge']);
    expect(dropped(parsed)).toEqual([]);
    expect(parsed.kind === 'ready' ? parsed.unused : null).toEqual(['b']);
  });

  test('keeps a whole block whole, with nothing dropped', () => {
    expect(dropped(salvaged('root = Stack([Badge("ok")])'))).toEqual([]);
  });

  const refused: [string, string[]][] = [
    ['a form that lost a part', ['root = Stack([c, d])', 'c = Choice("a", ["x"])', 'd = Callout()']],
    ['a lost field', ['root = Stack([a, c])', 'a = Badge("ok")', 'c = Choice("a")']],
    ['a lost button', ['root = Stack([a, b])', 'a = Badge("ok")', 'b = Button(1)']],
    ['a form under a broken parent', ['root = Stack([a, c])', 'a = Badge("ok")', 'c = Card(1, [Choice("pick", ["A", "B"])])']],
    ['a field next to a string that names it', ['root = Stack([a, c, d])', 'a = Text("Button(")', 'c = Choice("pick", ["A"])', 'd = Pie("x")']],
    ['a form after a comment with a quote', ['root = Stack([a, c])', 'a = Badge("ok")', "# it's the form", 'c = Card(1, [Choice("pick", ["A", "B"])])']],
    ['a form after a line comment with a quote', ['root = Stack([a, c])', 'a = Badge("ok") // don\'t drop it', 'c = Card(1, [Choice("pick", ["A", "B"])])']],
    ['an unused form after a comment with a double quote', ['root = Stack([a, b])', 'a = Badge("ok")', '# a " mark', 'c = Choice("pick", ["A"])', 'b = Pie("x")']],
    ['a field swallowed by stray quotes', ['root = Stack([a, c, d, e])', 'a = Text("it"s")', 'c = Choice("pick", ["A"])', 'd = Text("don"t")', 'e = Pie("x")']],
    ['a field swallowed by doubled closing quotes', ['root = Stack([a, c, d, e])', 'a = Text("size 5"")', 'c = Choice("pick", ["A"])', 'd = Text("size 7"")', 'e = Pie("x")']],
    ['a field swallowed after a quote and a comma', ['root = Stack([a, c, d, e])', 'a = Text("a ", b")', 'c = Choice("pick", ["A"])', 'd = Text("c ", d")', 'e = Pie("x")']],
    ['a fenced form whose call a comment splits', ['```', 'root = Stack([a, c])', 'a = Badge("ok")', 'c = Card(1, [Choice # option field', '("pick", ["A"])])', '```']],
    ['a field swallowed by a string left open', ['root = Stack([a, c, d])', 'a = Text("open', 'c = Choice("pick", ["A"])', 'd = Pie("x")']],
    ['a form name beside a fence outside strings', ['# ```', 'root = Stack([a, b])', 'a = Text("Button(")', 'b = Pie("x")']],
    ['an expression over an undefined name', ['root = Stack([a, s])', 'a = Badge("ok")', 's = Stat("Revenue", missing * 100)']],
    ['a block cut short', ['root = Stack([a])', 'a = Badge("no']],
    ['a block with nothing left', ['root = Stack([d])', 'd = Callout()']],
    ['no Stack root', ['root = Card("x", [Badge("ok")])']],
  ];
  for (const [name, lines] of refused) {
    test(`refuses ${name}`, () => {
      expect(salvaged(...lines).kind).toBe('invalid');
    });
  }

  test('a form left unused draws anyway and is named under the block', () => {
    const parsed = salvaged('root = Stack([a])', 'a = Badge("ok")', 'c = Choice("pick", ["A", "B"])');
    expect(parsed.kind).toBe('ready');
    expect(childNames(parsed)).toEqual(['Badge']);
    expect(parsed.kind === 'ready' ? parsed.unused : null).toEqual(['c']);
  });

  test('a page keeps the whole block invalid', () => {
    expect(parseUiBlock('root = Stack([a, d])\na = Badge("ok")\nd = Callout()', true).kind).toBe('invalid');
  });

  test('a fold with nothing inside goes without a word, on a page and in a form too', () => {
    const source = 'root = Stack([c, d])\nc = Choice("a", ["x"])\nd = Details("Method notes")';
    expect(childNames(parseUiBlock(source, true))).toEqual(['Choice']);
    expect(dropped(salvaged(source))).toEqual([]);
  });
});

describe('noteSlot', () => {
  const root = (source: string) => {
    const parsed = parseUiBlock(source, true);
    if (parsed.kind !== 'ready') throw new Error(parsed.kind);
    return parsed.root;
  };

  test('goes before the last run of buttons, inside the card that holds them', () => {
    expect(noteSlot(root([
      'root = Stack([intro, form])',
      'intro = Text("Pick one")',
      'form = Card("Scope", [Choice("scope", ["Minimal", "Broad"]), Button("Send", "primary"), Button("Skip", "secondary")])',
    ].join('\n')))).toEqual({ parent: '1', index: 1 });
  });

  test('a row of buttons moves as one, and a block without buttons has no place', () => {
    expect(noteSlot(root('root = Stack([Choice("a", ["x"]), Row([Button("Send"), Button("Skip")])])'))).toEqual({ parent: '', index: 1 });
    expect(noteSlot(root('root = Stack([Text("no buttons")])'))).toBeNull();
  });
});

describe('extension blocks', () => {
  const extensions = collectExtensionBlocks([{ guestId: 'desk', name: 'DeskChart', description: 'A chart', args: ['title', 'values'], entry: 'b.html' }]);
  const diagram = collectExtensionBlocks([{ guestId: 'viz', name: 'DeskDiagram', description: 'A diagram', args: ['spec', 'title'], jsonArgs: ['spec'], entry: 'd.html' }]);

  test('a call parses with its arguments under their names', () => {
    const parsed = parseUiBlock('root = Stack([chart])\nchart = DeskChart("Builds", "3,5,8")', true, false, extensions);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${JSON.stringify(parsed)}`);
    const [chart] = childrenOf(parsed.root);
    expect(chart.typeName).toBe('DeskChart');
    expect(chart.props).toMatchObject({ title: 'Builds', values: '3,5,8' });
  });

  test('a declared JSON argument parses alongside a string argument', () => {
    const spec = { direction: 'row', nodes: [{ id: 'a', label: 'A' }], edges: [] };
    const parsed = parseUiBlock(`root = Stack([DeskDiagram(${JSON.stringify(spec)}, "Draft")])`, true, false, diagram);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${JSON.stringify(parsed)}`);
    const [chart] = childrenOf(parsed.root);
    expect(chart?.props).toEqual({ spec, title: 'Draft' });
  });

  test('a legacy CSV argument rejects arrays, including when salvaging the reply', () => {
    const source = 'root = Stack([DeskChart("Builds", [3, 5, 8]), DeskChart("Sales", "2,4")])';
    const page = parseUiBlock(source, true, false, extensions);
    if (page.kind !== 'invalid') throw new Error(`expected invalid, got ${page.kind}`);
    expect(page.errors.join('\n')).toContain('DeskChart /values: field "/values" expects string but got array');
    const reply = parseUiBlock(source, true, true, extensions);
    if (reply.kind !== 'ready') throw new Error(`expected ready, got ${reply.kind}`);
    expect(childrenOf(reply.root).map((child) => child.props)).toEqual([{ title: 'Sales', values: '2,4' }]);
  });

  test('a JSON declaration does not accept objects in a different argument', () => {
    const source = 'root = Stack([DeskDiagram({nodes: []}, {text: "Draft"})])';
    expect(parseUiBlock(source, true, false, diagram).kind).toBe('invalid');
  });

  test('a salvaged reply keeps an extension call whose argument is JSON', () => {
    const parsed = parseUiBlock('root = Stack([bad, chart])\nbad = Text(1)\nchart = DeskDiagram({"nodes": [{"id": "a", "label": "A"}]})', true, true, diagram);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${JSON.stringify(parsed)}`);
    expect(childrenOf(parsed.root).map((child) => child.typeName)).toEqual(['DeskDiagram']);
  });

  test('a JSON workflow does not allow salvage when the block also has an expression', () => {
    const source = 'root = Stack([Text(1), DeskDiagram({steps: []}), Stat("Total", 2 * 100)])';
    expect(parseUiBlock(source, true, true, diagram).kind).toBe('invalid');
  });

  test('a wrong value on a catalog component still names its type', () => {
    const parsed = parseUiBlock('root = Stack([Text(1)])', true, false, extensions);
    if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind}`);
    expect(parsed.errors.join('\n')).toContain('expects string');
  });

  test('it sits inside a card like any other item', () => {
    const parsed = parseUiBlock('root = Stack([Card("Stats", [DeskChart("Builds", "3")])])', true, false, extensions);
    expect(parsed.kind).toBe('ready');
  });

  test('without the extension the name is unknown and a reply draws the rest', () => {
    const source = 'root = Stack([note, chart])\nnote = Text("Before")\nchart = DeskChart("Builds", "3")';
    expect(parseUiBlock(source, true).kind).toBe('invalid');
    const salvaged = parseUiBlock(source, true, true);
    if (salvaged.kind !== 'ready') throw new Error(`expected ready, got ${salvaged.kind}`);
    expect(childrenOf(salvaged.root).map((child) => child.typeName)).toEqual(['Text']);
    expect(salvaged.dropped.join('\n')).toContain('DeskChart');
  });

  test('an unmatched closer is dropped before an extension call is validated', () => {
    const broken = 'root = Stack([chart])\nchart = DeskChart("Builds"] , "3,5")';
    const intended = 'root = Stack([chart])\nchart = DeskChart("Builds", "3,5")';
    for (const salvage of [false, true]) {
      const expected = parseUiBlock(intended, true, salvage, extensions);
      expect(expected.kind).toBe('ready');
      expect(parseUiBlock(broken, true, salvage, extensions)).toEqual(expected);
    }
    const parsed = parseUiBlock(broken, true, false, extensions);
    if (parsed.kind !== 'ready') throw new Error(`expected ready, got ${parsed.kind}`);
    expect(childrenOf(parsed.root)[0].props).toMatchObject({ title: 'Builds', values: '3,5' });
  });

  test('an unmatched closer never turns a malformed extension call into a valid one', () => {
    const broken = 'root = Stack([d])\nd = DeskDiagram({"nodes": []}], {text: "Draft"})';
    for (const salvage of [false, true]) {
      const parsed = parseUiBlock(broken, true, salvage, diagram);
      if (parsed.kind !== 'invalid') throw new Error(`expected invalid, got ${parsed.kind}`);
      expect(parsed.errors.join('\n')).toContain('DeskDiagram');
    }
  });

  test('a name the catalog or an earlier extension holds is left out', () => {
    const taken = collectExtensionBlocks([
      { guestId: 'a', name: 'Card', description: 'x', args: [], entry: 'a.html' },
      { guestId: 'a', name: 'First', description: 'x', args: [], entry: 'a.html' },
      { guestId: 'b', name: 'First', description: 'x', args: [], entry: 'b.html' },
    ]);
    expect([...taken.keys()]).toEqual(['First']);
    expect(taken.get('First')?.guestId).toBe('a');
  });

  test('no extension means the same empty set, so a parse keeps its memo', () => {
    expect(collectExtensionBlocks([])).toBe(NO_EXTENSION_BLOCKS);
  });
});

test('the SDK reserves exactly the names of the catalog', () => {
  expect([...GUEST_BLOCK_RESERVED_NAMES].sort()).toEqual(Object.keys(blockProps).sort());
});
