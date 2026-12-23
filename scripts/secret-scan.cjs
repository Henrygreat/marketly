#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const COMPROMISED_PASSWORD_SHA256 = new Set([
  'bec44dcb30f9fc14ab95d81721b72d4f84bd8116e68cac57a738c29e1efa7a31',
]);

const SKIP_DIRS = new Set(['node_modules', '.next', '.git', '.local-data', 'dist-scripts', 'out', '.expo']);
const SKIP_FILES = new Set(['package-lock.json']);
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico', '.woff2']);

const SECRET_RULES = [
  { id: 'private-key', regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g },
  { id: 'openai-key', regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{24,}\b/g },
  { id: 'google-api-key', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { id: 'aws-access-key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'github-token', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { id: 'resend-key', regex: /\bre_[A-Za-z0-9]{20,}\b/g },
  { id: 'slack-token', regex: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/g },
  { id: 'supabase-token', regex: /\b(?:sbp|sb_secret)_[A-Za-z0-9_-]{20,}\b/g },
  { id: 'jwt-token', regex: /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g },
  {
    id: 'weak-session-fallback',
    regex: new RegExp(['marketly-dev-secret', 'do-not-use-in-prod'].join('-'), 'g'),
  },
  {
    id: 'hardcoded-hash-password',
    regex: /\b(?:hashPassword|hashScryptPassword)\(\s*['"`]([^'"`]{4,})['"`]\s*\)/g,
  },
  {
    id: 'postgres-credential-url',
    regex: /postgres(?:ql)?:\/\/([^:\s'"`]+):([^@\s'"`]+)@([^\s'"`)]+)/g,
  },
];

function maskValue(value) {
  if (!value || value.length <= 8) return '***';
  return `${value.slice(0, 4)}***${value.slice(-4)}`;
}

function isAllowedPlaceholder(filePath, ruleId, match) {
  if (ruleId === 'postgres-credential-url') {
    const raw = match[0];
    if (raw.includes('${POSTGRES_USER') || raw.includes('postgresql://user:pass@postgres-host')) {
      return true;
    }
  }
  if (ruleId === 'hardcoded-hash-password') {
    // Unit tests must generate random passwords at runtime rather than committing literals
    return false;
  }
  return false;
}

function scanText(filePath, content) {
  const findings = [];
  const normalizedPath = filePath.replace(/\\/g, '/');

  for (const rule of SECRET_RULES) {
    rule.regex.lastIndex = 0;
    for (const match of content.matchAll(rule.regex)) {
      if (isAllowedPlaceholder(normalizedPath, rule.id, match)) continue;
      const line = content.slice(0, match.index).split(/\r?\n/).length;
      findings.push({
        file: normalizedPath,
        line,
        rule: rule.id,
        preview: maskValue(match[0]),
      });
    }
  }

  // Flag known compromised password string via SHA-256 without embedding plaintext
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const tokens = lines[i].match(/[A-Za-z0-9!@#$%^&*_.-]{8,}/g) || [];
    for (const token of tokens) {
      const digest = crypto.createHash('sha256').update(token).digest('hex');
      if (COMPROMISED_PASSWORD_SHA256.has(digest)) {
        findings.push({
          file: normalizedPath,
          line: i + 1,
          rule: 'compromised-password-literal',
          preview: maskValue(token),
        });
      }
    }
  }

  // Prevent demo seed files from creating admin users or reusing admin@marketly.ng in seeds
  if (normalizedPath.endsWith('seed-data.ts') || normalizedPath.endsWith('seed.sql')) {
    if (
      /isAdmin\s*:\s*true|role\s*:\s*['"](?:ADMIN|SUPER_ADMIN|MODERATOR|VERIFICATION_OFFICER|SUPPORT)['"]|admin@marketly\.ng/i.test(
        content
      )
    ) {
      findings.push({
        file: normalizedPath,
        line: 1,
        rule: 'seeded-admin-account',
        preview: 'admin account in seed file',
      });
    }
  }

  return findings;
}

function collectWorkingFiles(rootDir) {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        const rel = path.relative(rootDir, path.join(dir, entry.name));
        if (SKIP_FILES.has(entry.name)) continue;
        if (BINARY_EXT.has(path.extname(entry.name).toLowerCase())) continue;
        files.push(rel);
      }
    }
  }
  walk(rootDir);
  return files;
}

function scanRepository(rootDir = process.cwd(), includeHistory = false) {
  const findings = [];

  // 1. Refuse tracked .env files (other than .env.example)
  try {
    const tracked = execFileSync('git', ['ls-files'], { cwd: rootDir, encoding: 'utf8' })
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
    for (const rel of tracked) {
      const base = path.basename(rel);
      if (base.startsWith('.env') && base !== '.env.example') {
        findings.push({
          file: rel,
          line: 1,
          rule: 'tracked-env-file',
          preview: base,
        });
      }
    }
  } catch {
    // Non-git environment: continue filesystem scan
  }

  // 2. Scan working directory files
  for (const rel of collectWorkingFiles(rootDir)) {
    const full = path.join(rootDir, rel);
    const content = fs.readFileSync(full, 'utf8');
    findings.push(...scanText(rel, content));
  }

  // 3. Optional full Git history scan
  if (includeHistory) {
    const revs = execFileSync('git', ['rev-list', '--all'], { cwd: rootDir, encoding: 'utf8' })
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
    const scannedBlobs = new Set();
    for (const rev of revs) {
      const treeOut = execFileSync('git', ['ls-tree', '-r', rev], { cwd: rootDir, encoding: 'utf8' })
        .trim()
        .split(/\r?\n/)
        .filter(Boolean);
      for (const row of treeOut) {
        const match = row.match(/^\d+\s+blob\s+([0-9a-f]+)\t(.+)$/);
        if (!match) continue;
        const [, blobHash, rel] = match;
        if (scannedBlobs.has(blobHash)) continue;
        scannedBlobs.add(blobHash);
        const base = path.basename(rel);
        if (SKIP_FILES.has(base) || BINARY_EXT.has(path.extname(base).toLowerCase())) continue;
        const content = execFileSync('git', ['cat-file', '-p', blobHash], {
          cwd: rootDir,
          encoding: 'utf8',
          maxBuffer: 5 * 1024 * 1024,
        });
        for (const f of scanText(rel, content)) {
          findings.push({ ...f, commit: rev.slice(0, 7) });
        }
      }
    }
  }

  return findings;
}

if (require.main === module) {
  const includeHistory = process.argv.includes('--history');
  const findings = scanRepository(process.cwd(), includeHistory);
  if (findings.length > 0) {
    console.error(`Secret scan found ${findings.length} issue(s):`);
    for (const f of findings) {
      const scope = f.commit ? `[${f.commit}] ` : '';
      console.error(` - ${scope}${f.file}:${f.line} (${f.rule}) -> ${f.preview}`);
    }
    process.exit(1);
  }
  console.log(
    `Secret scan passed cleanly (${includeHistory ? 'working tree + full git history' : 'working tree'}).`
  );
}

module.exports = {
  scanText,
  scanRepository,
};
