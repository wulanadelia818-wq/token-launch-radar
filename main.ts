// Token launch radar entry (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), values every pre-token protocol with the
// peer-ratio model in lib/model.ts, and writes into /output (or $MAKEFUN_OUTPUT_DIR):
//   board.json    the ranked board, each row with its farm plan
//   data.js       the same data for the dashboard page
//   dashboard/    this repository's static page (index.html, app.css, app.js)
//   screenshots/  this repository's three screenshots of that page
//   dossier.json  the judge's summary, written last by the vendored make.fun library
//
// Try it: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function option(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 && at + 1 < process.argv.length ? process.argv[at + 1]! : fallback;
}

const inputArg = option('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
const outDir = option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

function fail(message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(1);
}

if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}`);

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const radar = buildRadar(snapshot);
const problem = boardIssue(radar.rows, snapshot);
if (problem !== null) fail(`the model wrote a board the gate refuses: ${problem}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ as_of: radar.as_of, rows: radar.rows })}\n`);
writeFileSync(join(outDir, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);

function copyPlainFiles(from: string, to: string): string[] {
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.') || !statSync(join(from, name)).isFile()) continue;
    copyFileSync(join(from, name), join(to, name));
    names.push(name);
  }
  return names;
}

copyPlainFiles(join(here, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyPlainFiles(join(here, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} images, 3 are needed`);

// The dossier goes last: the scorer rebuilds it from /output and compares the bytes.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

const watch = radar.rows.filter((r) => r.watchlist).length;
process.stdout.write(`token radar: ${radar.rows.length} rows (${watch} watchlist, ${radar.rows.length - watch} below the floor), top ${radar.rows[0]!.name}\n`);
