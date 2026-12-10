// Gate check for a local out/ directory. Node 22+, no dependencies.
//   node scripts/check.mjs out
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from '../vendor/makefun-board.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = dirname(here);
const out = process.argv[2] ? (process.argv[2].startsWith('/') ? process.argv[2] : join(repo, process.argv[2])) : join(repo, 'out');
const snapPath = process.argv[3] || '/workspace/token-radar/kit/token-radar-01-kit/input/snapshot.json';

const fails = [];
function fail(msg) { fails.push(msg); }

const snap = JSON.parse(readFileSync(snapPath, 'utf8'));
const known = new Set(snap.protocols.map((p) => p.slug));
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
const rows = Array.isArray(board) ? board : board.rows;
if (!Array.isArray(rows)) fail('board.json has no rows array');
else {
  if (rows.length < 100 || rows.length > 4000) fail(`row count ${rows.length} is outside 100..4000`);
  const slugs = new Set();
  const ranks = [];
  let prev = Infinity;
  let allEqual = true;
  const first = rows[0]?.implied_value_usd;
  for (const r of rows) {
    if (typeof r.slug !== 'string' || /\s/.test(r.slug) || r.slug.length < 1 || r.slug.length > 128) fail(`bad slug ${r.slug}`);
    else if (!known.has(r.slug)) fail(`slug not in snapshot: ${r.slug}`);
    if (slugs.has(r.slug)) fail(`duplicate slug ${r.slug}`);
    slugs.add(r.slug);
    if (typeof r.name !== 'string' || r.name.length === 0) fail(`empty name ${r.slug}`);
    if (!Number.isSafeInteger(r.rank) || r.rank < 1) fail(`bad rank on ${r.slug}`);
    ranks.push(r.rank);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 100_000_000_000_000) {
      fail(`bad implied value on ${r.slug}: ${r.implied_value_usd}`);
    }
    if (r.implied_value_usd > prev) fail(`value rises at rank ${r.rank}`);
    if (r.implied_value_usd !== first) allEqual = false;
    prev = r.implied_value_usd;
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      fail(`${r.slug} has ${r.farm_steps?.length} farm steps`);
    } else {
      for (const step of r.farm_steps) {
        if (typeof step !== 'string') { fail(`${r.slug} farm step is not a string`); continue; }
        const n = step.trim().length;
        if (n < 20 || n > 600) fail(`${r.slug} farm step length ${n}`);
        if (/has no token/i.test(step)) fail(`${r.slug} says a protocol has no token`);
      }
    }
  }
  ranks.sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) { fail(`ranks are not 1..N (missing ${i + 1})`); break; }
  if (rows.length > 1 && allEqual) fail('every implied value is equal');
  const missing = snap.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) fail(`watchlist missing ${missing.length}: ${missing.slice(0, 5).join(', ')}`);
  const stat = statSync(join(out, 'board.json'));
  if (stat.size > 8 * 1024 * 1024) fail(`board.json is ${stat.size} bytes`);
}

const dashDir = join(out, 'dashboard');
const dashFiles = [];
function walk(dir, rel) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) { fail(`dot name in dashboard: ${rel}${name}`); continue; }
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, `${rel}${name}/`);
    else {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name)) fail(`bad dashboard name ${name}`);
      dashFiles.push(rel + name);
      const text = readFileSync(p, 'utf8');
      const ext = name.slice(name.lastIndexOf('.'));
      if (ext === '.css' || ext === '.js' || ext === '.html') {
        if (/https?:\/\//i.test(text)) fail(`${rel}${name} contains an http(s) URL`);
      }
    }
  }
}
walk(dashDir, '');
if (!dashFiles.includes('index.html')) fail('dashboard has no index.html');
if (!dashFiles.some((f) => f.endsWith('.css'))) fail('dashboard has no css');
if (!dashFiles.some((f) => f.endsWith('.js'))) fail('dashboard has no js');
let dashBytes = 0;
for (const f of dashFiles) dashBytes += statSync(join(dashDir, f)).size;
if (dashFiles.length > 400) fail(`dashboard has ${dashFiles.length} files`);
if (dashBytes > 4 * 1024 * 1024) fail(`dashboard is ${dashBytes} bytes`);
if (dashBytes > 60_000) fail(`dashboard source is ${dashBytes} bytes, over the 60KB budget that keeps the dossier text whole`);

function pngSize(buf) {
  if (buf.length >= 24 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), kind: 'png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 8) {
      if (buf[i] !== 0xff) break;
      const mark = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (mark >= 0xc0 && mark <= 0xc3) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5), kind: 'jpeg' };
      i += 2 + len;
    }
  }
  return null;
}

const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).sort();
if (shots.length < 3 || shots.length > 4) fail(`screenshots count ${shots.length}`);
const stems = new Set();
for (const name of shots) {
  const m = /^(1-board|2-detail|3-filtered)\.(png|jpe?g)$/i.exec(name);
  if (!m) fail(`unexpected screenshot ${name}`);
  else stems.add(m[1].toLowerCase());
  const buf = readFileSync(join(out, 'screenshots', name));
  if (buf.length > 524288) fail(`${name} is ${buf.length} bytes, over 512 KiB`);
  if (buf.length < 40_000) fail(`${name} is ${buf.length} bytes, under 40 KB`);
  const dim = pngSize(buf);
  if (!dim) fail(`${name} is neither a PNG nor a JPEG`);
  else {
    const long = Math.max(dim.w, dim.h);
    const short = Math.min(dim.w, dim.h);
    if (long > 1440) fail(`${name} long side ${long}`);
    if (short < 800) fail(`${name} short side ${short}`);
    if (dim.w !== 1440 || dim.h !== 900) fail(`${name} is ${dim.w}x${dim.h}, expected 1440x900`);
  }
}
for (const stem of ['1-board', '2-detail', '3-filtered']) {
  if (!stems.has(stem)) fail(`missing ${stem}.png or ${stem}.jpg`);
}

const dossierPath = join(out, 'dossier.json');
const got = readFileSync(dossierPath);
if (got.length > 800_000) fail(`dossier.json is ${got.length} bytes, over 800 KB`);
const expected = Buffer.from(buildDossier(out, {
  text_max_bytes: 65536,
  screenshots: { max: 4, max_bytes: 524288 },
  dashboard: { max_files: 400, max_bytes: 4194304 },
}));
if (!got.equals(expected)) fail('dossier.json is not byte-for-byte buildDossier');
const parsed = JSON.parse(got.toString('utf8'));
if (typeof parsed.text === 'string' && (parsed.text.includes('[Cut at') || parsed.text.includes('not shown'))) {
  fail('dossier text truncated the dashboard source');
}

if (fails.length) {
  for (const f of fails) process.stderr.write(`FAIL ${f}\n`);
  process.stderr.write(`${fails.length} check(s) failed\n`);
  process.exit(1);
}
process.stdout.write(`ok: ${rows.length} rows, watchlist ${snap.watchlist.length}, dashboard ${dashBytes} bytes, dossier ${got.length} bytes, ${shots.length} screenshots\n`);
