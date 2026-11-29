#!/usr/bin/env node
/* Guard the Chromium 53 promise.
   node --check proves a file parses in a modern engine; this proves it does not
   use syntax the TV's engine (Chromium 53) cannot parse, or APIs it does not
   have. Also checks that every file index.html references exists. */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const FORBIDDEN = [
  { re: /\?\.(?!\d)/, what: 'optional chaining (Chrome 80)' },
  { re: /\?\?/, what: 'nullish coalescing (Chrome 80)' },
  { re: /\basync\b/, what: 'async functions (Chrome 55)' },
  { re: /\bawait\b/, what: 'await (Chrome 55)' },
  { re: /\{\s*\.\.\.\s*[\w$]/, what: 'object spread (Chrome 60)' },
  { re: /Object\.(entries|values|fromEntries)\b/, what: 'Object.entries/values (Chrome 54)' },
  { re: /Array\.from\b/, what: 'fine in Chrome 45, listed only as a reminder: remove if seen' },
  { re: /\.padStart\(/, what: 'String.padStart (Chrome 57)' },
  { re: /\.finally\(/, what: 'Promise.finally (Chrome 63)' },
  { re: /\.flatMap?\(/, what: 'Array.flat/flatMap (Chrome 69)' },
  { re: /^\s*import\s+[\w{*]/m, what: 'ES modules (Chrome 61)' },
  { re: /^\s*export\s+(default|const|let|function|class)/m, what: 'ES modules (Chrome 61)' }
];

/* Array.from is valid on 53; drop it from the hard failures. */
const HARD = FORBIDDEN.filter((rule) => !/reminder/.test(rule.what));

/* Blank out comments, string literals, template literals and regex literals,
   keeping every newline in place so the line numbers reported below still point
   at the real line. Without this, prose ("async callbacks are dropped") and
   strings (the probe's 'Object.values' feature test) read as code and fail a
   build that is actually clean.
   Known gap: an expression inside a template literal is blanked with the rest
   of the template, so a forbidden token hidden inside ${...} is not caught. */
function strip(code) {
  const out = code.split('');
  const n = code.length;
  let i = 0;

  function blank(from, to) {
    for (let k = from; k < to && k < n; k++) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  }

  function regexCanStart(at) {
    let j = at - 1;
    while (j >= 0 && /\s/.test(code[j])) j--;
    if (j < 0) return true;
    const c = code[j];
    if ('([{,;:=!&|?+-*%~^<>'.indexOf(c) >= 0) return true;
    if (/[\w$]/.test(c)) {
      let k = j;
      while (k >= 0 && /[\w$]/.test(code[k])) k--;
      const word = code.slice(k + 1, j + 1);
      return /^(return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield)$/.test(word);
    }
    return false;
  }

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '/' && next === '/') {
      const start = i;
      while (i < n && code[i] !== '\n') i++;
      blank(start, i);
      continue;
    }

    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i = Math.min(n, i + 2);
      blank(start, i);
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const start = i;
      i++;
      while (i < n) {
        if (code[i] === '\\') { i += 2; continue; }
        if (code[i] === quote) { i++; break; }
        i++;
      }
      blank(start, i);
      continue;
    }

    if (ch === '/' && regexCanStart(i)) {
      const start = i;
      i++;
      let inClass = false;
      while (i < n) {
        const c = code[i];
        if (c === '\\') { i += 2; continue; }
        if (c === '\n') break;
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) { i++; break; }
        i++;
      }
      blank(start, i);
      continue;
    }

    i++;
  }

  return out.join('');
}

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

let failures = 0;

const files = walk(path.join(ROOT, 'js'), []).sort();
for (const file of files) {
  const relative = path.relative(ROOT, file);
  const source = fs.readFileSync(file, 'utf8');
  const code = strip(source).split('\n');
  const raw = source.split('\n');
  for (let i = 0; i < code.length; i++) {
    for (const rule of HARD) {
      if (rule.re.test(code[i])) {
        console.error(`${relative}:${i + 1} uses ${rule.what}`);
        console.error(`    ${(raw[i] || '').trim().slice(0, 160)}`);
        failures++;
      }
    }
  }
}

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const references = [];
const srcRe = /(?:src|href)="([^"]+)"/g;
let match = srcRe.exec(html);
while (match) {
  if (!/^https?:/.test(match[1])) {
    references.push(match[1]);
  }
  match = srcRe.exec(html);
}

for (const ref of references) {
  if (!fs.existsSync(path.join(ROOT, ref))) {
    console.error(`index.html references a missing file: ${ref}`);
    failures++;
  }
}

const scripts = references.filter((ref) => ref.endsWith('.js'));
console.log(`${files.length} scripts checked, ${scripts.length} referenced by index.html`);

if (failures) {
  console.error(`\n${failures} problem(s) found.`);
  process.exit(1);
}
console.log('ES2015 guard: clean');
