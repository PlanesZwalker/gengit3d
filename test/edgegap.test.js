import { describe, it, expect } from 'vitest';
import { enforceEdgeGap } from '../src/layout3d.js';

function chain(gaps) {
    // linear chain; gaps[i] = initial y-distance from commit i+1 to its parent i
    const nodes = [{ id: 'n0', y: 0, x: 0, z: 0, parents: [] }];
    const edges = [];
    let y = 0;
    for (let i = 0; i < gaps.length; i++) {
        y += gaps[i];
        nodes.push({ id: 'n' + (i + 1), y, x: 0, z: 0, parents: ['n' + i] });
        edges.push({ source: 'n' + (i + 1), target: 'n' + i });
    }
    return { nodes, edges };
}

describe('enforceEdgeGap', () => {
    it('spreads commits stacked by a burst below the minimum gap', () => {
        // five commits within one minute → nearly zero time spacing
        const g = chain([0.1, 0.1, 0.1, 0.1]);
        enforceEdgeGap(g, 'y', 7);
        for (let i = 1; i < g.nodes.length; i++) {
            expect(g.nodes[i].y - g.nodes[i - 1].y).toBeGreaterThanOrEqual(7 - 1e-9);
        }
    });

    it('leaves already-sparse history untouched', () => {
        const g = chain([20, 30, 25]);
        const before = g.nodes.map((n) => n.y);
        enforceEdgeGap(g, 'y', 7);
        expect(g.nodes.map((n) => n.y)).toEqual(before);
    });

    it('keeps a merge commit above both parents', () => {
        const g = {
            nodes: [
                { id: 'a', y: 0, x: 0, z: 0, parents: [] },
                { id: 'b', y: 5, x: 30, z: 0, parents: [] },
                { id: 'm', y: 5.5, x: 15, z: 0, parents: ['a', 'b'] },
            ],
            edges: [],
        };
        enforceEdgeGap(g, 'y', 7);
        expect(g.nodes[2].y).toBeGreaterThanOrEqual(7 + 5 - 1e-9); // above b (y=5) by 7
    });

    it('works along x for horizontal timeline views', () => {
        const g = chain([0.1, 0.1]);
        for (const n of g.nodes) { n.x = n.y; n.y = 0; }
        enforceEdgeGap(g, 'x', 7);
        expect(g.nodes[2].x - g.nodes[1].x).toBeGreaterThanOrEqual(7 - 1e-9);
    });

    it('never reorders the timeline (positions stay monotonic)', () => {
        const g = chain([1, 20, 0.5, 0.5, 15]);
        enforceEdgeGap(g, 'y', 7);
        for (let i = 1; i < g.nodes.length; i++) {
            expect(g.nodes[i].y).toBeGreaterThanOrEqual(g.nodes[i - 1].y);
        }
    });
});
