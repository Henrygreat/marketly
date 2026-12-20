import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import { assertProductionSecurityConfig } from '@/lib/server/production-guard';

const ROOT = process.cwd();

describe('Phase 0 — Security, Supabase Removal, Node 22 & PWA Icons', () => {
  it('removes Supabase packages and files cleanly', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.dependencies?.['@supabase/ssr']).toBeUndefined();
    expect(pkg.dependencies?.['@supabase/supabase-js']).toBeUndefined();
    expect(fs.existsSync(path.join(ROOT, 'src/lib/supabase'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'src/middleware.ts'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'supabase'))).toBe(false);
  });

  it('upgrades Dockerfile to Node.js 22', () => {
    const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
    expect(dockerfile).toMatch(/^FROM node:22-alpine/m);
  });

  it('provides valid favicon, Apple touch icon, PWA PNGs and Web Manifest', () => {
    const ico = fs.readFileSync(path.join(ROOT, 'public/favicon.ico'));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);

    for (const rel of [
      'public/apple-touch-icon.png',
      'public/icons/icon-192x192.png',
      'public/icons/icon-512x512.png',
    ]) {
      const png = fs.readFileSync(path.join(ROOT, rel));
      expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');
    }

    const svg = fs.readFileSync(path.join(ROOT, 'public/icon.svg'), 'utf8');
    expect(svg).toContain('<svg');

    const m = manifest();
    expect(m.name).toBe('Marketly Nigeria');
    expect(m.short_name).toBe('Marketly');
    expect(Array.isArray(m.icons)).toBe(true);
    expect(m.icons?.length).toBeGreaterThanOrEqual(2);
  });

  it('fails closed in production if SEED_DEMO_DATA or MARKETLY_ENABLE_DEMO_ACCOUNTS is enabled', () => {
    expect(() =>
      assertProductionSecurityConfig({
        NODE_ENV: 'production',
        SEED_DEMO_DATA: 'true',
        MARKETLY_ENABLE_DEMO_ACCOUNTS: 'false',
        MARKETLY_SESSION_SECRET: 'a-very-long-random-production-secret-32chars',
      })
    ).toThrow(/SEED_DEMO_DATA/);

    expect(() =>
      assertProductionSecurityConfig({
        NODE_ENV: 'production',
        SEED_DEMO_DATA: 'false',
        MARKETLY_ENABLE_DEMO_ACCOUNTS: 'true',
        MARKETLY_SESSION_SECRET: 'a-very-long-random-production-secret-32chars',
      })
    ).toThrow(/MARKETLY_ENABLE_DEMO_ACCOUNTS/);
  });
});
