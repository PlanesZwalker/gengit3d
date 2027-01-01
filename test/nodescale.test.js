import { describe, it, expect } from 'vitest';
import { nodeSpacing, fitRadius } from '../src/layout3d.js';

function makeGraph(spacing, count = 20) {
    // a linear chain where consecutive commits sit `spacing` units apart
    const nodes = [];
    const edges = [];
    for (let i = 0; i < count; i++) {
        nodes.push({ id: 'n' + i, x: 0, y: i * spacing, z: 0 });
        if (i > 0) edges.push({ source: 'n' + i, target: 'n' + (i - 1) });
    }
    return { nodes, edges };
}

describe('nodeSpacing', () => {
    it('measures the distance to the closest neighbour', () => {
        const sp = nodeSpacing(makeGraph(10));
        expect(sp.get('n5')).toBeCloseTo(10);
    });

    it('reflects dense packing', () => {
        const sp = nodeSpacing(makeGraph(2));
        expect(sp.get('n10')).toBeCloseTo(2);
    });
});

describe('fitRadius', () => {
    it('keeps the nominal radius when there is plenty of room', () => {
        expect(fitRadius(2.6, 50)).toBe(2.6);
    });

    it('shrinks the radius where commits are tightly packed', () => {
        expect(fitRadius(2.6, 3)).toBeLessThan(1.5);
    });

    it('leaves a visible gap between two fitted neighbours', () => {
        // two spheres fitted to a gap g occupy at most ~76% of g
        expect(fitRadius(2.6, 5) * 2).toBeLessThan(5);
    });

    it('never shrinks below 30% of nominal (stays visible/clickable)', () => {
        expect(fitRadius(2.6, 0.01)).toBeCloseTo(2.6 * 0.3);
    });

    it('returns the nominal radius for isolated nodes', () => {
        expect(fitRadius(2.6, undefined)).toBe(2.6);
    });
});
