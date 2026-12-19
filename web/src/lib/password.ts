/**
 * Password rules, identical to server/src/lib/security.js `passwordRules`:
 * ≥12 characters, upper case, lower case, number, symbol (anything not A-Z a-z 0-9).
 * ("Not one of the last 5" is only checked by the server.)
 */

export type PasswordRuleId = 'length' | 'upper' | 'lower' | 'number' | 'symbol';
export interface PasswordRule { id: PasswordRuleId; label: string; test: (pw: string) => boolean }

export const PASSWORD_RULES: PasswordRule[] = [
  { id: 'length', label: 'At least 12 characters', test: (pw) => pw.length >= 12 },
  { id: 'upper', label: 'An upper-case letter', test: (pw) => /[A-Z]/.test(pw) },
  { id: 'lower', label: 'A lower-case letter', test: (pw) => /[a-z]/.test(pw) },
  { id: 'number', label: 'A number', test: (pw) => /[0-9]/.test(pw) },
  { id: 'symbol', label: 'A symbol, like ! # or @', test: (pw) => /[^A-Za-z0-9]/.test(pw) },
];

export const PASSWORD_MESSAGES = {
  rules: 'The password doesn’t meet every rule below',
  reused: 'Choose a password you haven’t used here',
  mismatch: 'The two passwords don’t match',
  current: 'That isn’t your current password',
  enter: 'Enter your password',
  temp: 'Use 12+ characters with upper and lower case, a number and a symbol',
} as const;

export function passwordRules(pw = ''): Record<PasswordRuleId, boolean> {
  const out = {} as Record<PasswordRuleId, boolean>;
  for (const r of PASSWORD_RULES) out[r.id] = r.test(pw);
  return out;
}
export function checkPassword(pw = ''): { ok: boolean; results: Array<{ id: PasswordRuleId; label: string; met: boolean }> } {
  const results = PASSWORD_RULES.map((r) => ({ id: r.id, label: r.label, met: r.test(pw) }));
  return { ok: results.every((r) => r.met), results };
}
export const passwordOk = (pw = ''): boolean => PASSWORD_RULES.every((r) => r.test(pw));

/** What each rule asks for, in the words used by `passwordProblem` (same text as the server). */
const RULE_NEEDS: Record<PasswordRuleId, string> = {
  length: 'at least 12 characters',
  upper: 'an upper-case letter',
  lower: 'a lower-case letter',
  number: 'a number',
  symbol: 'a symbol, like ! # or @',
};
/**
 * Says which rules the password misses, e.g. "The password needs at least 12 characters and a symbol, like ! # or @".
 * Undefined when every rule is met. Identical to server/src/lib/security.js `passwordProblem`.
 */
export function passwordProblem(pw = ''): string | undefined {
  const missing = PASSWORD_RULES.filter((r) => !r.test(pw)).map((r) => RULE_NEEDS[r.id]);
  if (!missing.length) return undefined;
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
  return `The password needs ${list}`;
}

/** Random temporary password that always meets the rules (no look-alike characters). */
export function generateTempPassword(length = 16): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!#@$%&*?+='];
  const all = sets.join('');
  const n = Math.max(12, length);
  const rand = (max: number) => {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / max) * max;
    do crypto.getRandomValues(buf); while (buf[0] >= limit);
    return buf[0] % max;
  };
  const chars = sets.map((s) => s[rand(s.length)]);
  while (chars.length < n) chars.push(all[rand(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = rand(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}
