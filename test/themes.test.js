import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { THEMES, DEFAULT_THEME, getTheme, edgeStyleOf, EDGE_STYLE_DEFAULTS } from '../src/themes.js';

describe('themes', () => {
    it('uses a light theme by default', () => {
        expect(DEFAULT_THEME).toBe('daylight');
        expect(getTheme(DEFAULT_THEME).dark).toBe(false);
    });

    it('includes an expanded set of light themes', () => {
        const lightThemes = Object.values(THEMES).filter((theme) => !theme.dark);
        expect(lightThemes.length).toBeGreaterThanOrEqual(7);
        for (const key of ['frost', 'blush', 'mint', 'lavender']) {
            expect(THEMES[key]).toBeDefined();
            expect(THEMES[key].dark).toBe(false);
        }
    });

    it('gives every theme a complete edge look with visual variation', () => {
        const signatures = new Set();
        for (const theme of Object.values(THEMES)) {
            const look = edgeStyleOf(theme);
            for (const key of Object.keys(EDGE_STYLE_DEFAULTS)) {
                expect(look[key], `missing edge style key ${key}`).not.toBeUndefined();
            }
            expect(look.width).toBeGreaterThan(0);
            expect(look.segments).toBeGreaterThanOrEqual(3);
            expect(look.longEdgeFactor).toBeGreaterThan(0);
            signatures.add([look.width, look.segments, look.roughness, look.metalness, look.emissive, look.tint, look.tintMix].join('/'));
        }
        expect(signatures.size).toBeGreaterThan(10);
    });

    it('keeps the VS Code theme setting in sync with the registry', () => {
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        const setting = pkg.contributes.configuration.properties['gengit3d.defaultTheme'];
        expect(setting.default).toBe(DEFAULT_THEME);
        expect([...setting.enum].sort()).toEqual(Object.keys(THEMES).sort());
    });
});
