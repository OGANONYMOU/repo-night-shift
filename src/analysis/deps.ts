import type { CommandResult } from '../run-command.ts';

type AuditOutput = string | Pick<CommandResult, 'stdout' | 'code' | 'timedOut' | 'truncated'>;

const severities = ['info', 'low', 'moderate', 'high', 'critical'] as const;
type Severity = typeof severities[number];
type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseObject(raw?: string) {
  if (!raw) return;
  try {
    const value: unknown = JSON.parse(raw);
    if (isObject(value) && !Object.hasOwn(value, 'error')) return value;
  } catch {
    return undefined;
  }
}

function readAudit(raw?: AuditOutput) {
  if (typeof raw === 'object') {
    if (raw.timedOut || raw.truncated || (raw.code !== 0 && raw.code !== 1)) return;
    raw = raw.stdout;
  }
  const vulnerabilities = parseObject(raw)?.vulnerabilities;
  if (!isObject(vulnerabilities)) return;
  const findings = new Map<string, Severity>();
  for (const [name, details] of Object.entries(vulnerabilities)) {
    if (!isObject(details)) return;
    const severity = severities.find(level => level === details.severity);
    if (!severity) return;
    findings.set(name, severity);
  }
  return findings;
}

function readVersions(raw: string) {
  const data = parseObject(raw);
  if (!data) throw new Error('Invalid npm outdated output');
  const versions = new Map<string, { current: string; latest: string }>();
  for (const [name, item] of Object.entries(data)) {
    if (!isObject(item) || typeof item.current !== 'string' || typeof item.latest !== 'string') {
      throw new Error('Invalid npm outdated entry');
    }
    versions.set(name, { current: item.current, latest: item.latest });
  }
  return versions;
}

// npm returns status 1 for valid findings. Pass no audit for a timeout or command failure.
export function joinDependencies(outdated: string, audit?: AuditOutput) {
  const versions = readVersions(outdated);
  const findings = readAudit(audit);
  const names = new Set([...versions.keys(), ...(findings?.keys() ?? [])]);
  const packages = Array.from(names, name => {
    const severity = findings ? findings.get(name) ?? 'none' : 'unavailable';
    return { name, ...versions.get(name), severity } as const;
  });
  return { audit: findings ? 'available' : 'unavailable', packages } as const;
}

const points = { critical: 80, high: 60, moderate: 40, low: 20, info: 5, none: 0, unavailable: 0 };

function gap(current?: string, latest?: string) {
  const version = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;
  const from = version.exec(current ?? '');
  const to = version.exec(latest ?? '');
  if (!from || !to) return 0;
  for (const [index, weight] of [20, 10, 5].entries()) {
    const change = Number(to[index + 1]) - Number(from[index + 1]);
    if (change !== 0) return change > 0 ? weight : 0;
  }
  return 0;
}

export function priority(score: number) {
  if (score >= 80) return 'critical';
  if (score >= 60) return 'high';
  if (score >= 40) return 'medium';
  return score > 0 ? 'low' : 'none';
}

export function analyzeDependencies(outdated: string, audit?: AuditOutput) {
  const joined = joinDependencies(outdated, audit);
  const packages = joined.packages.map(row => {
    const score = Math.min(100, points[row.severity] + gap(row.current, row.latest));
    return { ...row, score, priority: priority(score) };
  });
  packages.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'en'));
  return { audit: joined.audit, packages };
}

export type DependencySummary = ReturnType<typeof analyzeDependencies>;
