// measure actual sphere overlap per view in the standalone viewer
import { spawn } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import puppeteer from 'puppeteer-core';
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const REPO = join(tmpdir(), 'gengit3d-showcase-repo');
const PORT = 8485;
const server = spawn('node', [join(ROOT, 'bin', 'gengit3d.js'), 'serve', '--port', String(PORT), '--dir', ROOT], { stdio: 'pipe' });
await new Promise((res) => { server.stdout.on('data', (d) => { if (String(d).includes('http')) res(); }); });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage();

for (const view of ['topological', 'real-branches', 'flat', 'radial']) {
    await page.goto(`http://localhost:${PORT}/?repo=${encodeURIComponent(REPO)}&view=${view}&clean=1`, { waitUntil: 'domcontentloaded' });
    const ok = await page.waitForFunction('window.__ready === true', { timeout: 20000 }).then(() => true).catch(() => false);
    if (!ok) { console.log(view + ': NEVER READY'); continue; }
    await new Promise(r => setTimeout(r, 600));
    const stats = await page.evaluate(`
        (() => {
            const api = window.__gengit3d;
            const g = api && api.graph;
            if (!g) return { err: 'no graph on api, keys: ' + Object.keys(api || {}).join(',') };
            const byId = new Map(g.nodes.map(n => [n.id, n]));
            let overlap = 0, total = 0, tight = 0;
            const worst = [];
            for (const e of g.edges) {
                const a = byId.get(e.source), b = byId.get(e.target);
                if (!a || !b || a._r === undefined) continue;
                const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
                if (d === 0) continue;
                total++;
                const ratio = ((a._r + b._r) / d);
                if (ratio > 1) { overlap++; if (worst.length < 3) worst.push(ratio.toFixed(2)); }
                if (ratio > 0.8) tight++;
            }
            const rs = g.nodes.map(n => n._r).filter(Boolean);
            return { total, overlap, tight, rMin: Math.min(...rs).toFixed(2), rMax: Math.max(...rs).toFixed(2), n: g.nodes.length };
        })()`);
    console.log(view + ':', JSON.stringify(stats));
}
await browser.close(); server.kill(); process.exit(0);
