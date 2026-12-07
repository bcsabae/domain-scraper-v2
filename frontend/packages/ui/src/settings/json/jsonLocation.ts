import { jsonLanguage } from '@codemirror/lang-json';

type Tree = ReturnType<typeof jsonLanguage.parser.parse>;
type SyntaxNode = Tree['topNode'];

const VALUE_NODES: ReadonlySet<string> = new Set(['Object', 'Array', 'String', 'Number', 'True', 'False', 'Null']);

export function parseJsonTree(text: string): Tree {
  return jsonLanguage.parser.parse(text);
}

function children(node: SyntaxNode): SyntaxNode[] {
  const list: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) list.push(child);
  return list;
}

function propertyKey(property: SyntaxNode, text: string): string | null {
  const name = property.getChild('PropertyName');
  if (!name) return null;
  try {
    return JSON.parse(text.slice(name.from, name.to)) as string;
  } catch {
    return null;
  }
}

export function findProperty(object: SyntaxNode, key: string, text: string): SyntaxNode | null {
  return object.getChildren('Property').find((property) => propertyKey(property, text) === key) ?? null;
}

function propertyValue(property: SyntaxNode): SyntaxNode | null {
  return children(property).find((child) => VALUE_NODES.has(child.name)) ?? null;
}

function step(node: SyntaxNode, segment: string, text: string): SyntaxNode | null {
  if (node.name === 'Object') {
    const property = findProperty(node, segment, text);
    return property ? propertyValue(property) : null;
  }
  if (node.name === 'Array') return children(node).filter((child) => VALUE_NODES.has(child.name))[Number(segment)] ?? null;
  return null;
}

export function rootValue(tree: Tree): SyntaxNode | null {
  return children(tree.topNode).find((child) => VALUE_NODES.has(child.name)) ?? null;
}

export function nodeAtPath(tree: Tree, path: readonly string[], text: string): SyntaxNode | null {
  let node = rootValue(tree);
  for (const segment of path) {
    const next = node ? step(node, segment, text) : null;
    if (!next) return node;
    node = next;
  }
  return node;
}

export function firstSyntaxError(tree: Tree): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  tree.iterate({
    enter: (node) => {
      if (found) return false;
      if (node.type.isError) found = { from: node.from, to: node.to };
      return undefined;
    },
  });
  return found;
}
