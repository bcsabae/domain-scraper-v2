import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const typesPath = fileURLToPath(new URL('../../../../types/api_v1.ts', import.meta.url));
const outputPath = fileURLToPath(new URL('../src/generated/api.gen.ts', import.meta.url));

function propertyName(member) {
  return member.name.text ?? member.name.getText();
}

function membersOf(node) {
  return ts.isTypeLiteralNode(node) ? node.members.filter(ts.isPropertySignature) : [];
}

function child(node, name) {
  const member = membersOf(node).find((m) => propertyName(m) === name);
  if (!member) throw new Error(`api_v1.ts: missing "${name}"`);
  return member.type;
}

function schemaNode(source) {
  const database = source.statements.find((s) => ts.isTypeAliasDeclaration(s) && s.name.text === 'Database');
  if (!database) throw new Error('api_v1.ts: no Database type');
  return child(database.type, 'api_v1');
}

function keysOf(node) {
  return membersOf(node).map(propertyName).sort();
}

export function extractApi(sourceText) {
  const source = ts.createSourceFile('api_v1.ts', sourceText, ts.ScriptTarget.Latest, true);
  const schema = schemaNode(source);
  const views = Object.fromEntries(
    membersOf(child(schema, 'Views')).map((view) => [propertyName(view), keysOf(child(view.type, 'Row'))]),
  );
  const rpcs = Object.fromEntries(
    membersOf(child(schema, 'Functions')).map((fn) => [propertyName(fn), keysOf(child(fn.type, 'Args'))]),
  );
  return { views, rpcs };
}

function sortedObject(record) {
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
}

export function render({ views, rpcs }) {
  const json = (value) => JSON.stringify(sortedObject(value), null, 2);
  return [
    `export const VIEW_COLUMNS = ${json(views)} as const;`,
    '',
    `export const RPC_ARGS = ${json(rpcs)} as const;`,
    '',
  ].join('\n');
}

function main() {
  const expected = render(extractApi(readFileSync(typesPath, 'utf8')));
  if (process.argv.includes('--check')) {
    const actual = readFileSync(outputPath, 'utf8');
    if (actual !== expected) {
      console.error('packages/core/src/generated/api.gen.ts is out of date with types/api_v1.ts: run npm run gen');
      process.exit(1);
    }
    return;
  }
  writeFileSync(outputPath, expected);
}

main();
