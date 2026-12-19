import type { EditorState } from '@codemirror/state';
import { type syntaxTree } from '@codemirror/language';
import { safelyEnsureSyntaxTree } from './safeSyntaxParsing';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];


export type DocumentSymbolKind = 'function' | 'method' | 'class' | 'type' | 'module' | 'heading';

export type DocumentSymbol = {
    name: string;
    kind: DocumentSymbolKind;
    line: number;
    from: number;
    depth: number;
};

const DECLARATION_KINDS = new Map<string, DocumentSymbolKind>(Object.entries({
    FunctionDeclaration: 'function',
    FunctionDefinition: 'function',
    FunctionItem: 'function',
    FunctionDecl: 'function',
    MethodDeclaration: 'method',
    MethodDecl: 'method',
    ClassDeclaration: 'class',
    ClassDefinition: 'class',
    InterfaceDeclaration: 'class',
    StructItem: 'class',
    TraitItem: 'class',
    ImplItem: 'class',
    TypeAliasDeclaration: 'type',
    EnumDeclaration: 'type',
    EnumItem: 'type',
    TypeSpec: 'type',
    ModItem: 'module',
} satisfies Record<string, DocumentSymbolKind>));

const BINDING_DECLARATIONS = new Map<string, DocumentSymbolKind>([
    ['VariableDeclaration', 'function'],
    ['PropertyDeclaration', 'method'],
]);
const FUNCTION_VALUES = new Set(['ArrowFunction', 'FunctionExpression']);

const NAME_NODES = new Set([
    'VariableDefinition',
    'PropertyDefinition',
    'TypeDefinition',
    'VariableName',
    'DefName',
    'FieldName',
    'BoundIdentifier',
    'TypeIdentifier',
]);

const HEADING_RE = /^(?:ATXHeading|SetextHeading)([1-6])$/;

const childNamed = (node: SyntaxNode, names: ReadonlySet<string>): SyntaxNode | null => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
        if (names.has(child.name)) return child;
    }
    return null;
};

export const symbolKindOf = (node: SyntaxNode): DocumentSymbolKind | null => {
    if (HEADING_RE.test(node.name)) return 'heading';
    const declared = DECLARATION_KINDS.get(node.name);
    if (declared) return declared;
    const binding = BINDING_DECLARATIONS.get(node.name);
    return binding && childNamed(node, FUNCTION_VALUES) ? binding : null;
};

const headingText = (state: EditorState, node: SyntaxNode): string => {
    const firstLine = state.doc.lineAt(node.from);
    return firstLine.text.replace(/^\s{0,3}#{1,6}\s*/, '').replace(/\s+#+\s*$/, '').trim();
};

export const readDocumentSymbols = (state: EditorState, timeoutMs = 200): DocumentSymbol[] => {
    const tree = safelyEnsureSyntaxTree(state, state.doc.length, timeoutMs);
    if (!tree) return [];
    const symbols: DocumentSymbol[] = [];
    const openEnds: number[] = [];
    tree.iterate({
        enter: (ref) => {
            const kind = symbolKindOf(ref.node);
            if (!kind) return;
            let name: string;
            let from: number;
            if (kind === 'heading') {
                name = headingText(state, ref.node);
                from = ref.from;
            } else {
                const nameNode = childNamed(ref.node, NAME_NODES);
                if (!nameNode) return;
                name = state.sliceDoc(nameNode.from, nameNode.to);
                from = nameNode.from;
            }
            if (!name) return;
            while (openEnds.length > 0 && openEnds[openEnds.length - 1] <= ref.from) openEnds.pop();
            const depth = kind === 'heading' ? Number(HEADING_RE.exec(ref.name)?.[1] ?? 1) - 1 : openEnds.length;
            symbols.push({ name, kind, line: state.doc.lineAt(from).number, from, depth });
            if (kind !== 'heading') openEnds.push(ref.to);
        },
    });
    return symbols;
};
