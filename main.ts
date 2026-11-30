// Token Launch Radar — entry point.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
//
// Reads the sealed snapshot, builds the board with lib/model.ts, and writes
// a self-contained output directory: board.json for machines, data.js plus
// the dashboard/ and screenshots/ copies for people, and dossier.json last,
// produced by the vendored library from the finished directory. Standard
// library only; two runs over the same snapshot produce the same bytes.

import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertBoardSane, buildBoard, type Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

function inputPathFromArgs(argv: string[]): string {
  const flag = argv.indexOf('--input');
  if (flag === -1 || argv[flag + 1] === undefined) {
    throw new Error('usage: node main.ts --input <snapshot.json>');
  }
  return argv[flag + 1]!;
}

function main(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const snapshot = JSON.parse(readFileSync(inputPathFromArgs(process.argv.slice(2)), 'utf8')) as Snapshot;
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? 'out';

  const rows = buildBoard(snapshot);
  assertBoardSane(rows, snapshot);

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows }, null, 2)}\n`);

  // The dashboard's data bundle: the ranked board, plus the protocols that
  // already trade, set aside with their real market caps for context.
  const launched = snapshot.protocols
    .filter((p) => p.mcap_usd !== null)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category, symbol: p.symbol,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd,
    }))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1));
  const dataJs = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    protocol_count: snapshot.protocols.length,
    watchlist_count: snapshot.watchlist.length,
    rows,
    launched,
  };
  writeFileSync(join(outDir, 'data.js'), `window.RADAR_DATA = ${JSON.stringify(dataJs)};\n`);

  cpSync(join(here, 'dashboard'), join(outDir, 'dashboard'), { recursive: true });
  cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });

  const dossier = buildDossier(outDir, {
    text_max_bytes: 65536,
    screenshots: { max: 8, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4 * 1024 * 1024 },
  });
  writeFileSync(join(outDir, 'dossier.json'), dossier);

  console.log(`board: ${rows.length} rows, watchlist ${snapshot.watchlist.length}/${snapshot.watchlist.length}, out: ${outDir}`);
}

main();
