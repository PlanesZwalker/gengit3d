// layout3d.js — assign 3D coordinates to git graph nodes.
//
// Strategy (deterministic, zero-dep, volumetric):
//   - y axis  = commit depth (time / generation), history grows UPWARD.
//   - xz plane = branch position around a cylinder (angle + radius), so each
//                branch is a distinct vertical strand with real depth separation.
//
// Branches are sorted by size. The most significant ones get evenly spaced
// angular slots on an inner radius; the long tail of tiny/fragment branches is
// spread on an outer ring so it reads as a background halo instead of a solid
// wall. Per-commit wobble (hash-based, deterministic) gives each strand organic
// volume so the render is clearly 3D rather than a flat plane.
//
// Deterministic: the same repo always renders the same shape (good for diffing).

/**
 * Compute layout coordinates for a graph produced by gitlog.parseGitLog.
 * Mutates node.x/y/z (+ node.lane, node.angle, node.radius) in place.
 * @param {object} graph
 * @param {object} [opts]
 * @param {number} [opts.height=300]        vertical extent of the time axis (y)
 * @param {number} [opts.radiusMajor=120]   radius for the prominent branches
 * @param {number} [opts.radiusMinor=195]   radius for the long-tail branches
 * @param {number} [opts.prominentCount=24] branches given a dedicated angular slot
 * @param {number} [opts.angleWobble=0.16]  per-commit angular spread (radians)
 * @param {number} [opts.radiusWobble=10]   per-commit radial spread
 */
export function layoutGraph(
    graph,
    {
        height = 300,
        radiusMajor = 100,
        radiusMinor = 250,
        prominentCount = 36,
        angleWobble = 0.05,
        radiusWobble = 5,
    } = {}
) {
    const branches = [...graph.branches].sort((a, b) => b.commits - a.commits);
    const nBranches = branches.length || 1;
    const nProminent = Math.min(prominentCount, nBranches);
    const GOLDEN = Math.PI * (3 - Math.sqrt(5)); // ~2.39996 rad

    // assign each branch an angle + radius. Golden-angle spacing keeps strands
    // from lining up, and concentric shells add radial separation so branches
    // are distinguishable even at similar angles. The long tail of tiny
    // branches is pushed far out into a faint halo, away from the main strands.
    const posOf = new Map();
    branches.forEach((b, rank) => {
        let angle, radius;
        if (rank < nProminent) {
            angle = rank * GOLDEN;
            radius = radiusMajor + (rank % 6) * 38; // 6 inner shells (120..310)
        } else {
            const k = rank - nProminent;
            angle = (k + 0.5) * GOLDEN;
            radius = radiusMinor + (k % 5) * 10; // outer halo (350..390)
        }
        posOf.set(b.id, { angle, radius });
    });

    const maxDepth = graph.nodes.reduce((m, n) => Math.max(m, n.depth), 0) || 1;

    // y axis: prefer the REAL commit DATE so the vertical axis is a true,
    // monotonic timeline. Fall back to topological depth when dates are absent.
    const tr = timeRange(graph);
    graph.axis = axisOf(tr);

    for (const n of graph.nodes) {
        const p = posOf.get(n.branch) || { angle: 0, radius: radiusMinor };
        const h1 = hash01(n.id);
        const h2 = hash01(n.id + '#r');
        const angle = p.angle + (h1 - 0.5) * 2 * angleWobble;
        const radius = p.radius + (h2 - 0.5) * 2 * radiusWobble;
        n.angle = angle;
        n.radius = radius;
        n.x = Math.cos(angle) * radius;
        n.z = Math.sin(angle) * radius;
        // history grows upward: oldest at the bottom, newest at the top
        n.y = timePos(n, tr, maxDepth, height);
        // Synthetic tip nodes (stash/empty-branch): offset slightly so they
        // don't overlap with the commit they point to.
        if (n.isTip) {
            const tipOffset = 8;
            n.x += Math.cos(angle) * tipOffset;
            n.z += Math.sin(angle) * tipOffset;
            n.y += tipOffset * 0.5;
        }
        n.lane = n.lane ?? 0; // legacy field kept for compatibility
    }

    return graph;
}

// cheap deterministic 0..1 hash from string
function hash01(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 100000) / 100000;
}

// Shared commit-time scale. Two properties:
//  - tolerates a few undated nodes (e.g. synthetic tips): time mode only
//    needs a majority of dated nodes; undated nodes fall back to depth.
//  - gap compression: dead zones (silence gaps between bursts of activity)
//    are capped so history doesn't stretch over huge empty spans. The scale
//    stays monotonic and proportional inside the gaps it keeps.
// tr.ts / tr.vs are the (real time -> visual time) breakpoints, also stored on
// graph.axis so the renderer's date ticks follow the same compressed scale.
function timeRange(graph) {
    const times = [];
    for (const n of graph.nodes) {
        const t = Date.parse(n.date);
        if (Number.isFinite(t)) times.push(t);
    }
    if (!times.length) return { tMin: Infinity, tMax: -Infinity, useTime: false, ts: [], vs: [], t2v: null, vMax: 0 };
    const ts = [...new Set(times)].sort((a, b) => a - b);
    const tMin = ts[0],
        tMax = ts[ts.length - 1];
    const span = tMax - tMin;

    // gaps wider than ~4% of the total span are dead zones: compress them.
    const maxGap = Math.max(span / 24, 1);
    const vs = [0];
    for (let i = 1; i < ts.length; i++) vs.push(vs[i - 1] + Math.min(ts[i] - ts[i - 1], maxGap));
    const vMax = vs[vs.length - 1];

    // real time -> compressed visual time (binary search + interpolation)
    const t2v = (t) => {
        if (t <= ts[0]) return vs[0];
        if (t >= ts[ts.length - 1]) return vMax;
        let lo = 0,
            hi = ts.length - 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (ts[mid] <= t) lo = mid;
            else hi = mid;
        }
        const f = (t - ts[lo]) / (ts[hi] - ts[lo]);
        return vs[lo] + (vs[hi] - vs[lo]) * f;
    };

    const useTime = times.length > graph.nodes.length / 2 && vMax > 0;
    return { tMin, tMax, useTime, ts, vs, t2v, vMax };
}

// axis descriptor shared by all views; carries the compressed scale so the
// renderer can place date ticks consistently with node positions.
function axisOf(tr, orient) {
    const axis = { mode: tr.useTime ? 'time' : 'depth', tMin: tr.tMin, tMax: tr.tMax };
    if (orient) axis.orient = orient;
    if (tr.useTime) {
        axis.times = tr.ts;
        axis.vtimes = tr.vs;
    }
    return axis;
}

// y/x position of a node on the time axis, with per-node depth fallback.
function timePos(n, tr, maxDepth, extent) {
    const t = Date.parse(n.date);
    if (tr.useTime && Number.isFinite(t)) return (tr.t2v(t) / tr.vMax - 0.5) * extent;
    return (n.depth / maxDepth - 0.5) * extent;
}

// ── View: chronological (linear timeline) ─────────────────────────────────
function layoutChronological(graph, { height = 300, width = 800 } = {}) {
    const tr = timeRange(graph);
    graph.axis = axisOf(tr, 'x');
    const maxDepth = graph.nodes.reduce((m, n) => Math.max(m, n.depth), 0) || 1;
    for (const n of graph.nodes) {
        const h1 = hash01(n.id);
        const h2 = hash01(n.id + '#r');
        if (tr.useTime) {
            n.x = timePos(n, tr, maxDepth, width);
            n.y = (n.depth / maxDepth - 0.5) * height;
        } else {
            n.x = (n.depth / maxDepth - 0.5) * width;
            n.y = (h1 - 0.5) * height;
        }
        n.z = (h2 - 0.5) * 40;
        // tips sit exactly on their target commit (same date+depth) — nudge
        // them forward so they stay visible instead of being a hidden twin.
        if (n.isTip) {
            n.z += 14;
            n.y += 6;
        }
        n.angle = 0;
        n.radius = 0;
        n.lane = 0;
    }
    return graph;
}

// ── View: author (cylindrical, grouped by author) ─────────────────────────
function layoutAuthor(graph, { height = 300, radiusMajor = 100, radiusMinor = 250, prominentCount = 36 } = {}) {
    // prominence = commit count, not alphabetical order
    const commitsOf = new Map();
    for (const n of graph.nodes) commitsOf.set(n.author, (commitsOf.get(n.author) || 0) + 1);
    const authors = [...commitsOf.keys()].sort(
        (a, b) => commitsOf.get(b) - commitsOf.get(a) || a.localeCompare(b)
    );
    const nAuthors = authors.length || 1;
    const nProminent = Math.min(prominentCount, nAuthors);
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));
    const posOf = new Map();
    authors.forEach((a, rank) => {
        let angle, radius;
        if (rank < nProminent) {
            angle = rank * GOLDEN;
            radius = radiusMajor + (rank % 6) * 38;
        } else {
            const k = rank - nProminent;
            angle = (k + 0.5) * GOLDEN;
            radius = radiusMinor + (k % 5) * 10;
        }
        posOf.set(a, { angle, radius });
    });
    const tr = timeRange(graph);
    graph.axis = axisOf(tr);
    const maxDepth = graph.nodes.reduce((m, n) => Math.max(m, n.depth), 0) || 1;
    for (const n of graph.nodes) {
        const p = posOf.get(n.author) || { angle: 0, radius: radiusMinor };
        const h1 = hash01(n.id);
        const h2 = hash01(n.id + '#r');
        const angle = p.angle + (h1 - 0.5) * 0.1;
        const radius = p.radius + (h2 - 0.5) * 10;
        n.angle = angle;
        n.radius = radius;
        n.x = Math.cos(angle) * radius;
        n.z = Math.sin(angle) * radius;
        n.y = timePos(n, tr, maxDepth, height);
        if (n.isTip) {
            n.x *= 1.1;
            n.z *= 1.1;
            n.y += 5;
        }
        n.lane = 0;
    }
    return graph;
}

// ── View: radial (concentric circles by date) ─────────────────────────────
function layoutRadial(graph, { height = 300, radiusStep = 30, maxRadius = 380 } = {}) {
    const tr = timeRange(graph);
    graph.axis = axisOf(tr);
    const maxDepth = graph.nodes.reduce((m, n) => Math.max(m, n.depth), 0) || 1;
    // group nodes by date (day)
    const byDate = new Map();
    for (const n of graph.nodes) {
        const t = Date.parse(n.date);
        const key = tr.useTime && Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : String(n.depth);
        if (!byDate.has(key)) byDate.set(key, []);
        byDate.get(key).push(n);
    }
    const dates = [...byDate.keys()].sort();
    const nRings = dates.length;
    // keep the disc bounded: compress ring spacing on long histories instead
    // of letting the radius grow to tens of thousands of units.
    const step = nRings > 1 ? Math.min(radiusStep, maxRadius / (nRings - 1)) : 0;
    for (let i = 0; i < nRings; i++) {
        const date = dates[i];
        const nodes = byDate.get(date);
        const radius = 60 + i * step;
        const angleStep = (Math.PI * 2) / nodes.length;
        nodes.forEach((n, j) => {
            const angle = j * angleStep + hash01(n.id) * 0.5;
            n.angle = angle;
            n.radius = radius;
            n.x = Math.cos(angle) * radius;
            n.z = Math.sin(angle) * radius;
            n.y = timePos(n, tr, maxDepth, height);
            if (n.isTip) {
                n.x *= 1.08;
                n.z *= 1.08;
                n.y += 5;
            }
            n.lane = 0;
        });
    }
    return graph;
}

// ── View: queue (columns like git log --graph) ───────────────────────────
function layoutQueue(graph, { height = 300, width = 800 } = {}) {
    const tr = timeRange(graph);
    graph.axis = axisOf(tr);
    const maxDepth = graph.nodes.reduce((m, n) => Math.max(m, n.depth), 0) || 1;
    // assign each branch to a column
    const branches = [...graph.branches].sort((a, b) => b.commits - a.commits);
    const colOf = new Map();
    branches.forEach((b, i) => colOf.set(b.id, i));
    const nCols = branches.length || 1;
    for (const n of graph.nodes) {
        const col = colOf.get(n.branch) ?? branches.length - 1;
        const h1 = hash01(n.id);
        const h2 = hash01(n.id + '#r');
        // columns centered in their slot — (col/nCols - 0.5) left the whole
        // graph shifted left, worst for 1-2 branches (all nodes at x=-400).
        n.x = ((col + 0.5) / nCols - 0.5) * width + (h1 - 0.5) * 10;
        n.y = timePos(n, tr, maxDepth, height);
        n.z = (h2 - 0.5) * 20;
        if (n.isTip) {
            n.z += 12;
            n.y += 5;
        }
        n.angle = 0;
        n.radius = 0;
        n.lane = col;
    }
    return graph;
}

// ── View: real-branches (cylindrical, real git branches) ─────────────────
function layoutRealBranches(graph, { height = 300, radiusMajor = 100, radiusMinor = 250, prominentCount = 36 } = {}) {
    // Use real branch names if available (node.branch is already set by parseGitLog)
    const branches = [...graph.branches].sort((a, b) => b.commits - a.commits);
    const nBranches = branches.length || 1;
    const nProminent = Math.min(prominentCount, nBranches);
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));
    const posOf = new Map();
    branches.forEach((b, rank) => {
        let angle, radius;
        if (rank < nProminent) {
            angle = rank * GOLDEN;
            radius = radiusMajor + (rank % 6) * 38;
        } else {
            const k = rank - nProminent;
            angle = (k + 0.5) * GOLDEN;
            radius = radiusMinor + (k % 5) * 10;
        }
        posOf.set(b.id, { angle, radius });
    });
    const tr = timeRange(graph);
    graph.axis = axisOf(tr);
    const maxDepth = graph.nodes.reduce((m, n) => Math.max(m, n.depth), 0) || 1;
    for (const n of graph.nodes) {
        const p = posOf.get(n.branch) || { angle: 0, radius: radiusMinor };
        const h1 = hash01(n.id);
        const h2 = hash01(n.id + '#r');
        const angle = p.angle + (h1 - 0.5) * 0.05;
        const radius = p.radius + (h2 - 0.5) * 5;
        n.angle = angle;
        n.radius = radius;
        n.x = Math.cos(angle) * radius;
        n.z = Math.sin(angle) * radius;
        n.y = timePos(n, tr, maxDepth, height);
        if (n.isTip) {
            n.x *= 1.08;
            n.z *= 1.08;
            n.y += 5;
        }
        n.lane = 0;
    }
    return graph;
}

// ── Dispatcher ─────────────────────────────────────────────────────────────
export function layoutGraphForView(graph, view = 'topological', opts = {}) {
    switch (view) {
        case 'chronological':
            layoutChronological(graph, opts);
            break;
        case 'author':
            layoutAuthor(graph, opts);
            break;
        case 'radial':
            layoutRadial(graph, opts);
            break;
        case 'queue':
            layoutQueue(graph, opts);
            break;
        case 'real-branches':
            layoutRealBranches(graph, opts);
            break;
        case 'topological':
        default:
            layoutGraph(graph, opts);
            break;
    }
    // spread time-compressed bursts so commits can't stack inside each other,
    // then renormalise the axis so dense repos keep their proportions instead
    // of growing an ever-longer tube; chronological's time axis is horizontal
    const tAxis = view === 'chronological' ? 'x' : 'y';
    const span = axisSpan(graph, tAxis);
    enforceEdgeGap(graph, tAxis, opts.minGap ?? 6);
    rescaleAxis(graph, tAxis, span);
    return graph;
}

/**
 * Optional light relaxation: nudges nodes apart within the same depth band so
 * dense columns breathe. Operates on the xz plane (radial), preserving the
 * vertical time axis. Opt-in via `--relax`.
 * @param {object} graph
 * @param {object} [opts]
 */
export function relax(graph, { iterations = 20, repel = 0.6 } = {}) {
    for (let it = 0; it < iterations; it++) {
        const cols = new Map();
        for (const n of graph.nodes) {
            if (!cols.has(n.depth)) cols.set(n.depth, []);
            cols.get(n.depth).push(n);
        }
        for (const [, col] of cols) {
            if (col.length < 2) continue;
            for (let i = 0; i < col.length; i++) {
                for (let j = i + 1; j < col.length; j++) {
                    const a = col[i],
                        b = col[j];
                    let dx = b.x - a.x,
                        dz = b.z - a.z;
                    const d2 = dx * dx + dz * dz;
                    const minD = 6;
                    if (d2 < minD * minD) {
                        const d = Math.sqrt(d2) || 0.001;
                        const push = ((minD - d) / d) * repel * 0.5;
                        dx *= push;
                        dz *= push;
                        b.x += dx;
                        b.z += dz;
                        a.x -= dx;
                        a.z -= dz;
                    }
                }
            }
        }
    }
    return graph;
}

/**
 * Distance to the closest node per node in the laid-out graph.
 *
 * Node meshes have a nominal size but the layout packs commits unevenly:
 * activity bursts compress nodes on the time axis, and braiding lanes put
 * unrelated commits side by side. Edge-only spacing misses the second case —
 * two nodes can touch without sharing an edge — so this measures the nearest
 * neighbour over ALL nodes (uniform spatial grid, O(n) average).
 *
 * Distances beyond RADIUS_FIT_HORIZON are irrelevant: the node is already far
 * enough from everything to keep its nominal radius (see fitRadius).
 *
 * @param {object} graph  positioned graph (nodes carry x/y/z)
 * @returns {Map<string, number>} node id → distance to its closest neighbour
 */
export const RADIUS_FIT_HORIZON = 15;

export function nodeSpacing(graph) {
    const nodes = graph.nodes || [];
    const min = new Map();
    const H = RADIUS_FIT_HORIZON;
    const CELL = H;
    const grid = new Map();
    const key = (x, y, z) =>
        Math.floor(x / CELL) + ',' + Math.floor(y / CELL) + ',' + Math.floor(z / CELL);
    for (const n of nodes) {
        const k = key(n.x, n.y, n.z);
        let cell = grid.get(k);
        if (!cell) grid.set(k, (cell = []));
        cell.push(n);
    }
    const bump = (id, d) => { if (!min.has(id) || d < min.get(id)) min.set(id, d); };
    for (const n of nodes) {
        const cx = Math.floor(n.x / CELL),
            cy = Math.floor(n.y / CELL),
            cz = Math.floor(n.z / CELL);
        let best = Infinity;
        for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++)
                for (let dz = -1; dz <= 1; dz++) {
                    const cell = grid.get((cx + dx) + ',' + (cy + dy) + ',' + (cz + dz));
                    if (!cell) continue;
                    for (const m of cell) {
                        if (m === n) continue;
                        const d = Math.hypot(n.x - m.x, n.y - m.y, n.z - m.z);
                        if (d > 0 && d < best) best = d;
                    }
                }
        // with CELL = horizon, the 27-cell neighbourhood covers every node
        // closer than H; anything not found there is "far" by definition
        if (best < Infinity) bump(n.id, best);
    }
    return min;
}

/**
 * Enforce a minimum parent→child separation along the time axis.
 *
 * Time-proportional layout compresses bursts of activity into near-zero
 * spacing: commits written minutes apart end up stacked inside each other,
 * and no amount of sphere shrinking can fix that (a radius fitted to a
 * 1-unit gap is invisible). The fix has to be positional: walk the timeline
 * once in ascending order and push each commit forward until it clears every
 * parent by minGap. A single pass suffices — positions only ever increase
 * along the time axis, so a node's ancestors are final by the time it is
 * processed. The timeline stays monotonic; sparse regions are untouched.
 *
 * @param {object} graph   positioned graph
 * @param {string} [axis]  the time direction in this view ('y' or 'x')
 * @param {number} [minGap=4.5]  minimum parent→child separation, in scene units
 */
export function enforceEdgeGap(graph, axis = 'y', minGap = 4.5) {
    const byId = new Map((graph.nodes || []).map((n) => [n.id, n]));
    const order = [...(graph.nodes || [])].sort((a, b) => a[axis] - b[axis]);
    for (const n of order) {
        if (n.isTip) continue; // decorative duplicates — nudged aside already
        for (const pid of n.parents || []) {
            const p = byId.get(pid);
            if (!p || p.isTip) continue;
            const need = p[axis] + minGap - n[axis];
            if (need > 0) n[axis] += need;
        }
    }
    return graph;
}

/**
 * Re-normalise positions along the time axis to the span the layout originally
 * produced, after enforceEdgeGap has stretched bursts apart. The stretch ratio
 * compresses everything uniformly — monotonicity and relative order survive —
 * so bursts borrow room from silence gaps (which the time compression had
 * already squeezed). Dense repos converge to an even division of the available
 * extent instead of an ever-growing tube; sparse repos barely change. Any
 * residual tightness is handled by fitRadius shrinking nodes, never overlap.
 *
 * @param {object} graph   positioned graph
 * @param {string} axis    'y' or 'x'
 * @param {number} targetSpan  the axis span to restore (measured pre-enforcement)
 */
export function rescaleAxis(graph, axis, targetSpan) {
    const nodes = graph.nodes || [];
    if (!nodes.length || !(targetSpan > 0)) return graph;
    let lo = Infinity, hi = -Infinity;
    for (const n of nodes) { if (n[axis] < lo) lo = n[axis]; if (n[axis] > hi) hi = n[axis]; }
    const span = hi - lo;
    if (!(span > targetSpan)) return graph; // only compress, never stretch
    const k = targetSpan / span;
    for (const n of nodes) n[axis] = lo + (n[axis] - lo) * k;
    return graph;
}

/** Measure the span of positions along an axis (helper for rescaleAxis). */
export function axisSpan(graph, axis) {
    let lo = Infinity, hi = -Infinity;
    for (const n of graph.nodes || []) { if (n[axis] < lo) lo = n[axis]; if (n[axis] > hi) hi = n[axis]; }
    return hi - lo;
}

export function fitRadius(nominal, gap) {
    if (!gap) return nominal;
    return Math.min(nominal, Math.max(nominal * 0.3, gap * 0.38));
}
