export interface Outcome {
  name: string;
  status: 'pass' | 'fail' | 'skip';
  message?: string;
  file?: string;
  line?: number;
}

function diagnostics(block: string): Partial<Outcome> {
  const location = /^ {2}location: ['"]?(.+):(\d+):\d+['"]?$/m.exec(block);
  const error = /^ {2}error: (.+)$/m.exec(block)?.[1];
  const result: Partial<Outcome> = {};
  if (location) {
    result.file = location[1];
    result.line = Number(location[2]);
  }
  if (error) {
    result.message = /^\|[-+]?$/.test(error)
      ? /^ {2}error: .+\n {4}(.+)$/m.exec(block)?.[1]
      : error.replace(/^(['"])(.*)\1$/, '$2').replaceAll("''", "'");
  }
  return result;
}

function parseResult(line: string, number: number): Outcome | undefined {
  const match = /^(not ok|ok) (\d+) - (.+)$/.exec(line);
  if (!match || Number(match[2]) !== number || / # TODO\b/i.test(line)) return;
  const name = match[3]!.replace(/ # SKIP\b.*$/i, '').trim();
  if (!name) return;
  const status = / # SKIP\b/i.test(line) ? 'skip' : match[1] === 'ok' ? 'pass' : 'fail';
  return { name, status };
}

function validSummary(lines: string[], rows: Outcome[]) {
  const totals = new Map([
    ['tests', rows.length], ['pass', rows.filter(row => row.status === 'pass').length],
    ['fail', rows.filter(row => row.status === 'fail').length],
    ['skipped', rows.filter(row => row.status === 'skip').length],
    ['todo', 0], ['cancelled', 0], ['suites', 0],
  ]);
  return lines.every(line => {
    if (!line || /^# duration_ms [\d.]+$/.test(line)) return true;
    const match = /^# (\w+) (\d+)$/.exec(line);
    return !!match && totals.get(match[1]!) === Number(match[2]);
  });
}

// Only accept complete, flat Node TAP 13 streams, optionally wrapped by npm.
export function parseTap(text: string): Outcome[] | 'unsupported' {
  const lines = text.split(/\r?\n/);
  const header = lines.indexOf('TAP version 13');
  if (header < 0 || lines.slice(0, header).some(line => line && !line.startsWith('> '))) return 'unsupported';
  const rows: Outcome[] = [];
  const names = new Set<string>();
  let i = header + 1;
  while (i < lines.length) {
    const line = lines[i++]!;
    if (line === `1..${rows.length}`) return validSummary(lines.slice(i), rows) ? rows : 'unsupported';
    if (!line || line.startsWith('# ')) continue;
    const row = parseResult(line, rows.length + 1);
    if (!row || names.has(row.name)) return 'unsupported';
    names.add(row.name);
    if (lines[i] === '  ---') {
      const end = lines.indexOf('  ...', ++i);
      const block = lines.slice(i, end);
      if (end < 0 || block.some(item => item && !item.startsWith('  '))) return 'unsupported';
      Object.assign(row, diagnostics(block.join('\n')));
      i = end + 1;
    }
    rows.push(row);
  }
  return 'unsupported';
}
