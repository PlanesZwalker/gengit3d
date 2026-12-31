// test/make-showcase-repo.mjs — generate a synthetic demo repository with a
// visually balanced history: ~340 commits over ~9 months, 10 feature branches
// with real merges, tags, and 6 authors. Deterministic (seeded PRNG) so the
// README showcase captures are reproducible.
//
// Usage: node test/make-showcase-repo.mjs [--out <dir>] [--force]
// Default output: <os-tmpdir>/gengit3d-showcase-repo (outside the working
// tree, so `git clean` in this repo never wipes it).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const OUT = resolve(outIdx >= 0 ? args[outIdx + 1] : join(tmpdir(), 'gengit3d-showcase-repo'));
const FORCE = args.includes('--force');

if (existsSync(OUT)) {
    if (!FORCE) { console.log('showcase repo already exists at ' + OUT + ' (use --force to rebuild)'); process.exit(0); }
    rmSync(OUT, { recursive: true, force: true });
}
mkdirSync(OUT, { recursive: true });

function mulberry32(seed) {
    return function () {
        seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rnd = mulberry32(20251015);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));

let clock = new Date('2025-03-03T10:00:00').getTime();
function advance(hMin = 5, hMax = 26) { clock += rint(hMin, hMax) * 3600 * 1000; }

function git(argsArr, env = {}) {
    return execFileSync('git', argsArr, { cwd: OUT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
}
function datedEnv(author) {
    const iso = new Date(clock).toISOString().replace('T', ' ').slice(0, 19) + ' +0100';
    return {
        GIT_AUTHOR_DATE: iso, GIT_COMMITTER_DATE: iso,
        GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email,
        GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email,
    };
}

const AUTHORS = [
    { name: 'Ada Moreau', email: 'ada@example.dev' },
    { name: 'Ravi Shankar', email: 'ravi@example.dev' },
    { name: 'Lena Vogt', email: 'lena@example.dev' },
    { name: 'Kofi Mensah', email: 'kofi@example.dev' },
    { name: 'Yuki Tanaka', email: 'yuki@example.dev' },
    { name: 'Marco Ruiz', email: 'marco@example.dev' },
];

const VERBS = ['add', 'fix', 'refactor', 'tune', 'extract', 'polish', 'simplify', 'harden', 'speed up', 'document'];
const OBJECTS = ['lane assignment', 'edge bundling', 'label placement', 'zoom easing', 'colour picking', 'culling pass', 'timeline ticks', 'hover path', 'merge detection', 'layout relax'];

function writeSomeFiles(files) {
    const n = rint(1, 2);
    for (let i = 0; i < n; i++) {
        const f = i === 0 && rnd() < 0.7 ? files[0] : pick(files);
        const lines = rint(2, 14);
        for (let j = 0; j < lines; j++) {
            appendFileSync(join(OUT, f), `// ${pick(VERBS)} ${pick(OBJECTS)} — step ${rint(100, 999)}\n`);
        }
    }
}

let commitCount = 0;
function commit(author, files, msg) {
    writeSomeFiles(files);
    git(['add', '-A']);
    advance();
    git(['commit', '-m', msg], datedEnv(author));
    commitCount++;
}

git(['init', '-b', 'main']);
git(['config', 'commit.gpgsign', 'false']);
const MAIN_FILES = ['src/core.js', 'src/render.js', 'src/camera.js', 'README.md'];
mkdirSync(join(OUT, 'src'), { recursive: true });
for (const f of MAIN_FILES) writeFileSync(join(OUT, f), '// project scaffold\n');

const FEATURES = [
    { name: 'feature/graph-lanes', file: 'src/lanes.js' },
    { name: 'feature/theme-engine', file: 'src/themes.js' },
    { name: 'feature/camera-physics', file: 'src/camera-rig.js' },
    { name: 'feature/diff-inspector', file: 'src/inspector.js' },
    { name: 'feature/export-pipeline', file: 'src/export.js' },
    { name: 'feature/perf-lod', file: 'src/lod.js' },
    { name: 'feature/search-filters', file: 'src/filters.js' },
    { name: 'feature/timeline-axis', file: 'src/timeline.js' },
    { name: 'fix/edge-flicker', file: 'src/edge-fix.js' },
    { name: 'feature/minimap', file: 'src/minimap.js' },
];
const TAGS = ['v0.1.0', 'v0.2.0', 'v0.3.0', 'v1.0.0', 'v1.1.0'];

advance();
git(['add', '-A']);
git(['commit', '-m', 'chore: initial project scaffold'], datedEnv(AUTHORS[0]));
commitCount++;

// Design notes — the demo history is shaped for visual legibility:
//  * all branches fork EARLY (first month) so the shared mainline segment
//    stays tiny — GenGit3D attributes commits by ref reachability order,
//    so late forks would make feature lanes "absorb" the mainline;
//  * lanes then run in parallel over the whole timeline (rich braids);
//  * two branches merge back in the final third, then retire — merge edges
//    stay visible but the merged lanes stop growing;
//  * merged branches are never deleted: their lane + tip card is the point.
const LANES = FEATURES.slice(0, 6).map((spec) => ({ ...spec, commits: 0, author: pick(AUTHORS), merged: false }));
const TARGET = 600;
let mergedCount = 0;

// phase 1 — main alone for a couple of weeks, then spawn every lane early
for (let i = 0; i < 6; i++) {
    commit(pick(AUTHORS), MAIN_FILES, `${pick(VERBS)}: ${pick(OBJECTS)} in core renderer`);
}
for (const lane of LANES) {
    for (let i = 0; i < 2; i++) {
        commit(pick(AUTHORS), MAIN_FILES, `${pick(VERBS)}: ${pick(OBJECTS)} in core renderer`);
    }
    git(['checkout', '-b', lane.name]);
    git(['checkout', 'main']);
}

// phase 2 — parallel development across all lanes
const lanes = () => ['main', ...LANES.filter((l) => !l.merged).map((l) => l.name)];
while (commitCount < TARGET * 0.62) {
    const open = lanes();
    const laneName = rnd() < 0.35 ? 'main' : pick(open);
    const lane = LANES.find((l) => l.name === laneName);
    git(['checkout', laneName]);
    const burst = rint(1, 2);
    for (let i = 0; i < burst && commitCount < TARGET; i++) {
        if (lane) commit(lane.author, [lane.file], `${pick(VERBS)}: ${pick(OBJECTS)} (${lane.name.replace(/^(feature|fix)\//, '')})`);
        else commit(pick(AUTHORS), MAIN_FILES, `${pick(VERBS)}: ${pick(OBJECTS)} in core renderer`);
    }
    git(['checkout', 'main']);
}

// phase 3 — merge two lanes back, then they retire
for (const lane of LANES.slice(0, 2)) {
    git(['checkout', 'main']);
    advance();
    git(['merge', '--no-ff', lane.name, '-m', `merge: ${lane.name} into main`], datedEnv(pick(AUTHORS)));
    commitCount++;
    mergedCount++;
    lane.merged = true;
    if (TAGS.length) {
        advance(1, 3);
        git(['tag', '-a', TAGS.shift(), '-m', 'release'], datedEnv(AUTHORS[0]));
    }
}

// phase 4 — finish the timeline across the remaining lanes
while (commitCount < TARGET) {
    const open = lanes();
    const laneName = rnd() < 0.4 ? 'main' : pick(open);
    const lane = LANES.find((l) => l.name === laneName);
    git(['checkout', laneName]);
    const burst = rint(1, 2);
    for (let i = 0; i < burst && commitCount < TARGET; i++) {
        if (lane) commit(lane.author, [lane.file], `${pick(VERBS)}: ${pick(OBJECTS)} (${lane.name.replace(/^(feature|fix)\//, '')})`);
        else commit(pick(AUTHORS), MAIN_FILES, `${pick(VERBS)}: ${pick(OBJECTS)} in core renderer`);
    }
    git(['checkout', 'main']);
}
// remaining release tags land on main near the tip
while (TAGS.length) {
    advance(1, 3);
    git(['tag', '-a', TAGS.shift(), '-m', 'release'], datedEnv(AUTHORS[0]));
}

console.log(`showcase repo ready: ${commitCount} commits, ${LANES.length + 1} lanes, ${mergedCount} merges`);
console.log('path: ' + OUT);
