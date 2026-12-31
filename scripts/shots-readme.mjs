// scripts/shots-readme.mjs — automated README showcase captures.
//
// Starts the GenGit3D server, drives the standalone viewer in headless Chrome
// (puppeteer-core + system Chrome) through the ?clean=1 showcase URL params,
// and writes polished, high-DPI assets to docs/shots/:
//
//   view-topological.png   dark hero — topological view, neon theme, bloom
//   diff-inspector.png     commit detail panel with colorized diff
//   view-radial-light.png  radial view, daylight theme
//   view-flat.png          flat 2D-lanes view with merge/tag labels
//   hero-movie.gif         seamless orbital loop (requires ffmpeg on PATH)
//
// Usage: npm run shots:readme

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { tmpdir } from 'node:os';
import puppeteer from 'puppeteer-core';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const OUT_DIR = join(ROOT, 'docs', 'shots');
const FRAMES_DIR = join(ROOT, 'docs', 'shots', '.frames');
const REPO = join(tmpdir(), 'gengit3d-showcase-repo');
const PORT = 8471;

const CHROME_CANDIDATES = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const chromePath = CHROME_CANDIDATES.find(existsSync);
if (!chromePath) { console.error('no system Chrome/Edge found'); process.exit(1); }

if (!existsSync(REPO)) {
    console.log('generating showcase repo…');
    execFileSync('node', [join(ROOT, 'test', 'make-showcase-repo.mjs')], { stdio: 'inherit' });
}
mkdirSync(OUT_DIR, { recursive: true });

// ── server ──────────────────────────────────────────────────────────────────
const server = spawn('node', [join(ROOT, 'bin', 'gengit3d.js'), 'serve', '--port', String(PORT), '--dir', ROOT], { stdio: 'pipe' });
await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('server start timeout')), 15000);
    server.stdout.on('data', (d) => { if (String(d).includes('http')) { clearTimeout(to); res(); } });
    server.stderr.on('data', (d) => console.error('[server]', String(d).trim()));
});
console.log('server up on port ' + PORT);

const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    args: ['--hide-scrollbars', '--mute-audio', '--force-color-profile=srgb'],
});

function qp(params) {
    const u = new URLSearchParams({ repo: REPO, clean: '1', ...params });
    return `http://127.0.0.1:${PORT}/?${u.toString()}`;
}

async function openShowcase(params, { width = 1600, height = 1000, dsf = 2 } = {}) {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: dsf });
    page.on('pageerror', (e) => console.error('[pageerror]', String(e).slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text().slice(0, 200)); });
    await page.goto(qp(params), { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction('window.__ready === true && !!window.__gengit3d', { timeout: 90000 });
    // let the camera fly-to animation settle
    await new Promise((r) => setTimeout(r, 2200));
    return page;
}

async function shot(page, name) {
    const file = join(OUT_DIR, name);
    await page.screenshot({ path: file });
    console.log('captured ' + name);
    await page.close();
}

const failures = [];
const onlyIdx = process.argv.indexOf('--only');
const ONLY = onlyIdx >= 0 ? process.argv[onlyIdx + 1].split(',') : null;
async function capture(name, fn) {
    if (ONLY && !ONLY.some((o) => name.startsWith(o))) return;
    try { await fn(); } catch (e) { failures.push(name + ': ' + e.message); console.error('FAILED ' + name + ': ' + e.message); }
}

// ── 1. topological hero (dark, neon, bloom) ─────────────────────────────────
await capture('view-topological.png', async () => {
    const page = await openShowcase({ theme: 'neon', view: 'topological', fx: 'bloom', fit: 'iso' });
    await shot(page, 'view-topological.png');
});

// ── 2. diff inspector — detail panel open on a merge commit ─────────────────
await capture('diff-inspector.png', async () => {
    const page = await openShowcase({ theme: 'tokyo', view: 'topological', fx: 'bloom', fit: 'iso' });
    // the detail panel only opens via a real canvas click (onClick → onSelect):
    // project a merge commit to screen coordinates and click it for real
    const pt = await page.evaluate(() => {
        const api = window.__gengit3d;
        const nodes = (api.graph && api.graph.nodes) || [];
        // a non-merge commit with real churn — merge commits have no patch to show
        let best = -1, bestChurn = -1;
        for (let i = 0; i < nodes.length; i++) {
            const c = nodes[i].churn || 0;
            if ((nodes[i].parents || []).length === 1 && c > bestChurn) { best = i; bestChurn = c; }
        }
        if (best < 0) best = Math.floor(nodes.length / 3);
        const n = nodes[best];
        // world position comes from the graph node; project through the camera
        const v = { x: n.x, y: n.y, z: n.z };
        const cam = api.camera;
        const p = new (Object.getPrototypeOf(cam.position).constructor)(v.x, v.y, v.z);
        p.project(cam);
        return {
            x: (p.x * 0.5 + 0.5) * window.innerWidth,
            y: (-p.y * 0.5 + 0.5) * window.innerHeight,
        };
    });
    await page.mouse.click(pt.x, pt.y);
    await new Promise((r) => setTimeout(r, 2600)); // auto-zoom flight + diff fetch
    // the click auto-zooms very close — dolly back out so the panel + context breathe
    await page.evaluate(() => {
        const api = window.__gengit3d;
        const c = api.controls;
        const dir = api.camera.position.clone().sub(c.target);
        dir.multiplyScalar(2.6);
        api.camera.position.copy(c.target).add(dir);
        api.camera.lookAt(c.target);
        c.update();
    });
    await new Promise((r) => setTimeout(r, 700));
    await shot(page, 'diff-inspector.png');
});

// ── 3. real-branches braids, light theme ────────────────────────────────────
await capture('view-branches-light.png', async () => {
    const page = await openShowcase({ theme: 'daylight', view: 'real-branches', fit: 'iso' });
    await shot(page, 'view-branches-light.png');
});

// ── 4. topological braids, light theme ──────────────────────────────────────
await capture('view-topological-light.png', async () => {
    const page = await openShowcase({ theme: 'daylight', view: 'topological', fit: 'iso' });
    await shot(page, 'view-topological-light.png');
});

// ── 5. hero orbital loop → GIF ──────────────────────────────────────────────
await capture('hero-movie.gif', async () => {
    const page = await openShowcase({ theme: 'tokyo', view: 'real-branches', fx: 'bloom', fit: 'iso' }, { width: 960, height: 600, dsf: 1 });
    const FRAMES = 100; // 5 s at 20 fps — one full revolution, seamless loop
    mkdirSync(FRAMES_DIR, { recursive: true });
    // freeze auto-rotate; we drive the azimuth manually for an exact 2π loop
    await page.evaluate(() => {
        const api = window.__gengit3d;
        api.controls.autoRotate = false;
        api.controls.enableDamping = false;
        api.controls.update();
    });
    for (let i = 0; i < FRAMES; i++) {
        await page.evaluate((frac) => {
            const api = window.__gengit3d;
            const c = api.controls;
            const angle = frac * Math.PI * 2;
            const pos = api.camera.position.clone().sub(c.target);
            const r = Math.hypot(pos.x, pos.z);
            const base = Math.atan2(pos.z, pos.x);
            if (window.__baseAngle == null) window.__baseAngle = base;
            const a = window.__baseAngle + angle;
            api.camera.position.set(
                c.target.x + r * Math.cos(a),
                api.camera.position.y,
                c.target.z + r * Math.sin(a)
            );
            api.camera.lookAt(c.target);
            c.update();
        }, i / FRAMES);
        await new Promise((r) => setTimeout(r, 40));
        await page.screenshot({ path: join(FRAMES_DIR, `f${String(i).padStart(4, '0')}.png`) });
    }
    await page.close();

    try {
        execFileSync('ffmpeg', ['-y', '-framerate', '20', '-i', join(FRAMES_DIR, 'f%04d.png'),
            '-vf', 'fps=20,scale=960:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse',
            join(OUT_DIR, 'hero-movie.gif')], { stdio: 'pipe' });
        console.log('captured hero-movie.gif');
    } catch (e) {
        throw new Error('ffmpeg failed — is it on PATH? ' + e.message);
    } finally {
        rmSync(FRAMES_DIR, { recursive: true, force: true });
    }
});

await browser.close();
server.kill();

if (failures.length) {
    console.error('\n' + failures.length + ' capture(s) failed:\n' + failures.join('\n'));
    process.exit(1);
}
console.log('\nall showcase assets written to docs/shots/');
