#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const compiledBundle = path.join(rootDir, 'dist-scripts', 'bootstrap-admin.cjs');
const tsEntry = path.join(__dirname, 'bootstrap-admin.ts');

// Inside the standalone Docker runner, scripts/bootstrap-admin.ts and devDependencies (tsx)
// are absent, so we execute the prebuilt esbuild bundle directly. In local dev checkouts with
// source + tsx present, run the TypeScript entry unless NODE_ENV=production forces the bundle.
if (fs.existsSync(compiledBundle) && (!fs.existsSync(tsEntry) || process.env.NODE_ENV === 'production')) {
  require(compiledBundle);
} else if (fs.existsSync(tsEntry)) {
  const tsxBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  );
  if (!fs.existsSync(tsxBin)) {
    if (fs.existsSync(compiledBundle)) {
      require(compiledBundle);
      return;
    }
    console.error(
      'Admin bootstrap failed: tsx is not installed and dist-scripts/bootstrap-admin.cjs was not found.'
    );
    process.exit(1);
  }
  const res = spawnSync(tsxBin, [tsEntry], {
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  });
  if (res.error) {
    console.error(`Admin bootstrap failed: ${res.error.message}`);
    process.exit(1);
  }
  process.exit(res.status ?? 1);
} else {
  console.error(
    'Admin bootstrap failed: neither dist-scripts/bootstrap-admin.cjs nor scripts/bootstrap-admin.ts was found.'
  );
  process.exit(1);
}
