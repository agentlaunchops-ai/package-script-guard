import fs from 'node:fs';
import path from 'node:path';

export const rules = {
  PSG001: 'Install lifecycle script is present',
  PSG002: 'Publish or pack lifecycle script is present',
  PSG003: 'Lifecycle script contains network, shell, or credential-looking command text',
  PSG004: 'Public package has no files allowlist',
  PSG005: 'Bin entry points outside the package root',
  PSG006: 'Dependency spec uses a local path or Git URL',
  PSG000: 'package.json could not be parsed'
};

const installScripts = new Set(['preinstall', 'install', 'postinstall']);
const publishScripts = new Set(['prepare', 'prepack', 'postpack', 'prepublish', 'prepublishOnly']);
const commandRiskPattern = /\b(curl|wget|nc|netcat|bash\s+-c|sh\s+-c|powershell|pwsh|chmod\s+\+x|sudo|ssh|scp)\b|TOKEN|SECRET|PASSWORD|PRIVATE_KEY/i;
const riskySpecPattern = /^(file:|link:|\.\.?\/|git\+|git:\/\/|ssh:\/\/|https:\/\/github\.com\/|github:)/i;

export function discoverPackageFiles(rootDir) {
  const found = [];
  walk(rootDir, found);
  return found.sort();
}

function walk(dir, found) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, found);
    } else if (entry.isFile() && entry.name === 'package.json') {
      found.push(fullPath);
    }
  }
}

export function scanProject(rootDir) {
  return discoverPackageFiles(rootDir).flatMap((filePath) => scanPackageFile(filePath));
}

export function scanPackageFile(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    return [finding('PSG000', 'package.json could not be parsed', filePath, 1, 'error')];
  }

  const findings = [];
  findings.push(...scanScripts(pkg.scripts || {}, filePath, text));
  findings.push(...scanPublishSurface(pkg, filePath, text));
  findings.push(...scanDependencies(pkg, filePath, text));
  return findings;
}

function scanScripts(scripts, filePath, text) {
  const findings = [];
  for (const [name, command] of Object.entries(scripts)) {
    if (installScripts.has(name)) {
      findings.push(
        finding('PSG001', `install lifecycle script "${name}" is present`, filePath, lineFor(text, `"${name}"`), 'error')
      );
    }
    if (publishScripts.has(name)) {
      findings.push(
        finding('PSG002', `publish/pack lifecycle script "${name}" is present`, filePath, lineFor(text, `"${name}"`), 'warning')
      );
    }
    if ((installScripts.has(name) || publishScripts.has(name)) && commandRiskPattern.test(String(command))) {
      findings.push(
        finding(
          'PSG003',
          `lifecycle script "${name}" contains command text that deserves review`,
          filePath,
          lineFor(text, `"${name}"`),
          'error'
        )
      );
    }
  }
  return findings;
}

function scanPublishSurface(pkg, filePath, text) {
  const findings = [];
  if (pkg.private !== true && !Array.isArray(pkg.files)) {
    findings.push(finding('PSG004', 'public package has no files allowlist', filePath, lineFor(text, '"name"'), 'warning'));
  }

  for (const [name, target] of Object.entries(normalizeBin(pkg.bin))) {
    if (typeof target !== 'string') continue;
    const normalized = path.normalize(target);
    if (path.isAbsolute(normalized) || normalized.startsWith('..')) {
      findings.push(
        finding('PSG005', `bin entry "${name}" points outside the package root`, filePath, lineFor(text, '"bin"'), 'error')
      );
    }
  }
  return findings;
}

function normalizeBin(bin) {
  if (!bin) return {};
  if (typeof bin === 'string') return { cli: bin };
  if (typeof bin === 'object') return bin;
  return {};
}

function scanDependencies(pkg, filePath, text) {
  const findings = [];
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const deps = pkg[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (!riskySpecPattern.test(String(spec))) continue;
      findings.push(
        finding('PSG006', `${field}.${name} uses non-registry spec "${spec}"`, filePath, lineFor(text, `"${name}"`), 'warning')
      );
    }
  }
  return findings;
}

function lineFor(text, needle) {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((line) => line.includes(needle));
  return index === -1 ? 1 : index + 1;
}

function finding(ruleId, message, filePath, line, severity) {
  return { ruleId, message, filePath, line, severity };
}

export function formatText(findings, rootDir = process.cwd()) {
  if (findings.length === 0) return 'package-script-guard: no findings';
  return findings
    .map((item) => {
      const rel = path.relative(rootDir, item.filePath) || item.filePath;
      return `${rel}:${item.line} ${item.ruleId} ${item.message}`;
    })
    .join('\n');
}

export function toSarif(findings, rootDir = process.cwd()) {
  const usedRules = new Set(findings.map((item) => item.ruleId));
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [
      {
        tool: {
          driver: {
            name: 'package-script-guard',
            informationUri: 'https://github.com/agentlaunchops-ai/package-script-guard',
            rules: Object.entries(rules)
              .filter(([id]) => usedRules.has(id))
              .map(([id, shortDescription]) => ({
                id,
                shortDescription: { text: shortDescription }
              }))
          }
        },
        results: findings.map((item) => ({
          ruleId: item.ruleId,
          level: item.severity === 'error' ? 'error' : 'warning',
          message: { text: item.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: path.relative(rootDir, item.filePath) || item.filePath },
                region: { startLine: item.line }
              }
            }
          ]
        }))
      }
    ]
  };
}
