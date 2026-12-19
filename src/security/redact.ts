const mask = '[REDACTED]';

export function redact(message: string, env = process.env) {
  const secrets = Object.entries(env)
    .filter(([key]) => /_(KEY|TOKEN)$/i.test(key))
    .map(([, value]) => value ?? '')
    .filter(Boolean).sort((a, b) => b.length - a.length);
  for (const secret of secrets) message = message.replaceAll(secret, mask);
  return message
    .replace(/\bBearer\s+[^\s"',]+/gi, `Bearer ${mask}`)
    .replace(/\b(?:[\w-]*token|api[_-]?key)["']?\s*[:=]\s*["']?[^\s"',}]+/gi, mask)
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_)[\w.-]+/g, mask)
    .replace(/(?<![\w.+%-])[\w.+%-]+@[\w.-]+\.[a-z]+/gi, mask);
}
