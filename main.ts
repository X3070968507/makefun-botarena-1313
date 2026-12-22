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

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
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

/**
 * Preflight the entry beside this file before copying anything, so a broken entry fails
 * here with every problem named at once instead of leaving a half-written /output behind:
 * game/index.html must exist, and screenshots/ must hold 3-4 PNG/JPEG images, each at most
 * 256 KiB, long side at most 1280 px and short side at least 480 px (PNG dimensions are
 * read from the IHDR header; JPEGs are checked by size and magic bytes only).
 */
function preflight(): string[] {
  const problems: string[] = [];
  if (!existsSync(join(here, 'game', 'index.html'))) {
    problems.push('game/index.html is missing (the page a browser opens, at game/ root)');
  }
  const shotsDir = join(here, 'screenshots');
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort()
    : [];
  if (shots.length < 3 || shots.length > 4) {
    problems.push(`screenshots/ holds ${shots.length} image(s), expected 3 or 4 (first by name is the cover)`);
  }
  for (const name of shots) {
    const path = join(shotsDir, name);
    const bytes = statSync(path).size;
    if (bytes > caps.screenshots!.max_bytes!) {
      problems.push(`screenshots/${name} is ${bytes} bytes (max ${caps.screenshots!.max_bytes})`);
    }
    const head = readFileSync(path).subarray(0, 24);
    const isPng = head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isPng && !isJpeg) {
      problems.push(`screenshots/${name} is neither a PNG nor a JPEG`);
    } else if (isPng && head.length >= 24) {
      const width = head.readUInt32BE(16);
      const height = head.readUInt32BE(20);
      if (Math.max(width, height) > 1280) problems.push(`screenshots/${name} is ${width}x${height}, long side over 1280 px`);
      if (Math.min(width, height) < 480) problems.push(`screenshots/${name} is ${width}x${height}, short side under 480 px`);
    }
  }
  return problems;
}

const problems = preflight();
if (problems.length > 0) {
  console.error(`BotArena: entry is not ready to hand in (${problems.length} problem(s)):`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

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
