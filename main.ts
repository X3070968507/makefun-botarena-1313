// BotArena entry program (Node 22, standard library only).
//
// The app itself is the static site under game/ (game/index.html plus its ES modules and
// stylesheet — no build step, no network request, opens in desktop Chrome from any static
// server, e.g. `node serve.ts`). This program hands it in: it copies game/ and screenshots/
// from beside this file to /output and writes /output/dossier.json with the vendored
// make.fun library, exactly the dossier the scorer rebuilds and compares byte for byte.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: text_max_bytes shapes the dossier bytes; the rest refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; game/ over 993 entries
// or 48 MiB, or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`BotArena: game/, screenshots/ and dossier.json written to ${out}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`BotArena: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
