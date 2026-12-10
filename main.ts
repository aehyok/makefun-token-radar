// Token radar. Reads the sealed snapshot, writes a ranked board and a static dashboard.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
//
// Node 22 or newer runs this file as TypeScript. The standard library only.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the board fails the gate: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}; three are required\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name} is not a plain image name\n`);
    process.exit(1);
  }
}

const dossierBytes = buildDossier(out, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(out, 'dossier.json'), dossierBytes);

const dossier = JSON.parse(new TextDecoder().decode(dossierBytes)) as { text?: string };
const text = dossier.text ?? '';
if (text.includes('[Cut at') || text.includes('not shown')) {
  process.stderr.write('token radar: dashboard source does not fit in the dossier text; shrink dashboard/\n');
  process.exit(1);
}

const moved = board.filter((r) => r.rank !== r.tvl_rank).length;
const v = radar.model.validation;
const calls = { FARM: 0, WATCH: 0, SKIP: 0 };
for (const r of board) calls[r.verdict]++;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows, ${radar.model.fit.n} comps\n` +
    `token radar: LOO Spearman ${v.loo_spearman} vs TVL ${v.loo_spearman_tvl} (lift ${v.loo_lift}); split ${v.split_spearman} vs ${v.split_spearman_tvl} (lift ${v.split_lift}); MdAPE ${v.loo_mdape} vs ${v.loo_mdape_baseline}\n` +
    `token radar: peer AUC ${radar.model.peer.auc} Brier ${radar.model.peer.brier}; repeat AUC ${radar.model.peer.auc_repeat} Brier ${radar.model.peer.brier_repeat}\n` +
    `token radar: curve a ${radar.model.fit.a} b ${radar.model.fit.b}; clamped ${radar.model.sanity.clamped}; verdicts FARM ${calls.FARM} WATCH ${calls.WATCH} SKIP ${calls.SKIP}; ${moved} ranks differ from TVL\n` +
    `token radar: extras growth ${radar.model.extras.growth.loo_lift_vs_curve}/${radar.model.extras.growth.split_lift_vs_curve} age ${radar.model.extras.age.loo_lift_vs_curve}/${radar.model.extras.age.split_lift_vs_curve} breadth ${radar.model.extras.breadth.loo_lift_vs_curve}/${radar.model.extras.breadth.split_lift_vs_curve}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, dashboard, ${shots.length} screenshots, dossier.json (${dossierBytes.length} bytes)\n`,
);
