import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const TARGET_PKG = '@agy-web/shared';

async function collectFiles(dir, ext) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectFiles(full, ext)));
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function checkTsSource(file, raw) {
  const code = stripComments(raw);
  const violations = [];

  // Match static import / export-from statements referencing @agy-web/shared
  const stmtRe =
    /(?:^|[;\n])\s*(import|export)\s+((?:type\s+)?(?:\{[^}]*\}|[^\n;]+?))\s+from\s+(['"])@agy-web\/shared\3/g;
  for (const match of code.matchAll(stmtRe)) {
    const kind = match[1];
    const clause = match[2].trim();
    if (clause.startsWith('type ') || clause.startsWith('type{')) {
      continue;
    }
    const braceMatch = /^\{([\s\S]*)\}$/.exec(clause);
    if (braceMatch) {
      const specifiers = braceMatch[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (specifiers.length > 0 && specifiers.every((s) => /^type\s+/.test(s))) {
        continue;
      }
    }
    violations.push(`${file}: non-type ${kind} from ${TARGET_PKG}`);
  }

  // Side-effect import: import '@agy-web/shared'
  const sideEffectRe = /(?:^|[;\n])\s*import\s+(['"])@agy-web\/shared\1/g;
  for (const _ of code.matchAll(sideEffectRe)) {
    violations.push(`${file}: side-effect import of ${TARGET_PKG}`);
  }

  // Dynamic import() or require()
  const callRe = /\b(?:import|require)\s*\(\s*(['"])@agy-web\/shared\1\s*\)/g;
  for (const _ of code.matchAll(callRe)) {
    violations.push(`${file}: runtime import/require of ${TARGET_PKG}`);
  }

  return violations;
}

function checkJsDist(file, raw) {
  const code = stripComments(raw);
  if (
    code.includes(`'${TARGET_PKG}'`) ||
    code.includes(`"${TARGET_PKG}"`)
  ) {
    return [`${file}: runtime reference to ${TARGET_PKG} in compiled output`];
  }
  return [];
}

async function main() {
  const srcFiles = await collectFiles(path.join(rootDir, 'server', 'src'), '.ts');
  const distFiles = await collectFiles(path.join(rootDir, 'server', 'dist'), '.js');

  const violations = [];

  for (const file of srcFiles) {
    const content = await fs.readFile(file, 'utf8');
    violations.push(...checkTsSource(path.relative(rootDir, file), content));
  }

  for (const file of distFiles) {
    const content = await fs.readFile(file, 'utf8');
    violations.push(...checkJsDist(path.relative(rootDir, file), content));
  }

  if (violations.length > 0) {
    console.error('Disallowed runtime import(s) from @agy-web/shared:');
    for (const v of violations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
