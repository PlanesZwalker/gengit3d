// test/xss-repro.mjs — reproduce the branch-name XSS in the standalone viewer.
// Creates a repo with a branch named  x"><img/src="x"onerror="window.__xss=1">
// a perfectly valid git ref name), loads the viewer, and reports whether
// the injected markup executed.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import puppeteer from 'puppeteer-core';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const REPO = join(tmpdir(), 'gengit3d-xss-repo');
const PORT = 8477;
const EVIL = 'x"><img/src="x"onerror="window.__xss=1">';

const chromePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);

rmSync(REPO, { recursive: true, force: true });
mkdirSync(REPO, { recursive: true });
const git = (args) => execFileSync('git', args, { cwd: REPO, env: { ...process.env, GIT_AUTHOR_DATE: '2024-01-01T00:00:00', GIT_COMMITTER_DATE: '2024-01-01T00:00:00' } });
git(['init', '-b', 'main']);
git(['config', 'user.email', 't@t']); git(['config', 'user.name', 't']);
writeFileSync(join(REPO, 'f.txt'), '1');
git(['add', '.']); git(['commit', '-m', 'c1']);
writeFileSync(join(REPO, 'f.txt'), '2');
git(['add', '.']); git(['commit', '-m', 'c2']);
git(['checkout', '-b', 'evilbase']);
writeFileSync(join(REPO, 'g.txt'), 'x');
git(['add', '.']); git(['commit', '-m', 'evil commit']);
git(['checkout', 'main']);
// Windows can't store < > in loose-ref file names — write the evil ref into
// packed-refs instead (exactly what a cloned/gc'd repo looks like).
const sha = git(['rev-parse', 'evilbase']).toString().trim();
writeFileSync(join(REPO, '.git', 'packed-refs'),
    '# pack-refs with: peeled fully-peeled sorted\n' + sha + ' refs/heads/' + EVIL + '\n');
git(['branch', '-D', 'evilbase']);
console.log('evil branch created:', EVIL);

const server = spawn('node', [join(ROOT, 'bin', 'gengit3d.js'), 'serve', '--port', String(PORT), '--dir', ROOT], { stdio: 'pipe' });
await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('server timeout')), 15000);
    server.stdout.on('data', (d) => { if (String(d).includes('http')) { clearTimeout(to); res(); } });
});

const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--mute-audio'] });
const page = await browser.newPage();
page.on('dialog', async (d) => { console.log('!! JS DIALOG (alert/confirm) fired:', d.type()); await d.dismiss(); });
const url = `http://localhost:${PORT}/?repo=${encodeURIComponent(REPO)}`;
await page.goto(url, { waitUntil: 'domcontentloaded' });
try {
    await page.waitForFunction('window.__ready === true', { timeout: 20000 });
} catch { console.log('!! viewer never became ready'); }
await new Promise((r) => setTimeout(r, 1500));
const xss = await page.evaluate('window.__xss || null');
const branchItems = await page.evaluate(`document.querySelectorAll('#legend .item[data-branch], .legend .item[data-branch], .item[data-branch]').length`);
console.log('branch items rendered:', branchItems);
console.log(xss ? 'VULNERABLE — injected img onerror executed (window.__xss set)' : 'not exploited — no injection detected');
await browser.close();
server.kill();
process.exit(xss ? 1 : 0);
