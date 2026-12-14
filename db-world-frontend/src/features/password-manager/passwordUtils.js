/**
 * Password Manager — shared crypto + strength utilities
 * ------------------------------------------------------
 * Single source of truth for secure generation and strength scoring.
 * Previously the generator was copy-pasted in GeneratePassword + AddPassword;
 * both now import from here.
 */

export { generatePassword, generatePassphrase, WORDS, POOLS } from './generatorUtils';

// ─── Strength scoring ─────────────────────────────────────────────────────────
// Levels are index 0..4. Colors are chosen to hold 4.5:1 on both black + white.
export const STRENGTH_LEVELS = [
  { key: 'empty',  label: '—',           color: '#64748b', glow: 'rgba(100,116,139,0.0)'  },
  { key: 'weak',   label: 'Very weak',   color: '#ef4444', glow: 'rgba(239,68,68,0.35)'   },
  { key: 'fair',   label: 'Weak',        color: '#f97316', glow: 'rgba(249,115,22,0.35)'  },
  { key: 'good',   label: 'Fair',        color: '#eab308', glow: 'rgba(234,179,8,0.35)'   },
  { key: 'strong', label: 'Strong',      color: '#22c55e', glow: 'rgba(34,197,94,0.38)'   },
  { key: 'elite',  label: 'Excellent',   color: '#14b8a6', glow: 'rgba(20,184,166,0.42)'  },
];

const activePoolSize = (pw) => {
  let size = 0;
  if (/[a-z]/.test(pw)) size += 26;
  if (/[A-Z]/.test(pw)) size += 26;
  if (/[0-9]/.test(pw)) size += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) size += 32;
  return size || 1;
};

// Generated values carry a policy-derived entropy bound. The legacy scorer
// below remains unchanged because the vault shares its scale with the server.
export const generatorStrength = (bits) => {
  const level = bits < 28 ? 1 : bits < 40 ? 2 : bits < 60 ? 3 : bits < 90 ? 4 : 5;
  return {
    bits, level, pct: Math.min(100, Math.round(bits / 128 * 100)),
    ...STRENGTH_LEVELS[level],
  };
};

/**
 * Score a password. Returns entropy bits, a 0–5 level index, and the
 * matching STRENGTH_LEVELS entry. Level 5 ("Excellent") = the teal accent tier.
 */
export const scorePassword = (pw) => {
  if (!pw) return { bits: 0, level: 0, ...STRENGTH_LEVELS[0], pct: 0 };

  const poolSize = activePoolSize(pw);
  let bits = pw.length * Math.log2(poolSize);

  // Light heuristics: penalise obvious repeats / sequences.
  if (/(.)\1{2,}/.test(pw)) bits -= 8;              // aaa, 111
  if (/(?:0123|1234|abcd|qwer|asdf)/i.test(pw)) bits -= 8;
  bits = Math.max(bits, 0);

  let level;
  if (bits < 28)      level = 1;
  else if (bits < 40) level = 2;
  else if (bits < 60) level = 3;
  else if (bits < 90) level = 4;
  else                level = 5;

  // pct drives the meter fill; caps at 128 bits for a full bar.
  const pct = Math.min(100, Math.round((bits / 128) * 100));

  return { bits: Math.round(bits), level, pct, ...STRENGTH_LEVELS[level] };
};

// ─── Vault-level analysis (weak / reused across all credentials) ──────────────
/**
 * Given the vault list (array of { host, credentials:[{ id, strength, reused, ... }] }), returns
 * per-credential flags plus aggregate counts for the dashboard. The list carries no passwords: the
 * server scores each one (same scale as scorePassword) and says whether another entry shares it.
 */
export const analyzeVault = (vault = []) => {
  const flags = {};        // credId -> { level, weak, reused }
  let weak = 0;
  let reused = 0;
  let total = 0;

  vault.forEach((entry) =>
    entry.credentials?.forEach((c) => {
      total += 1;
      const level = c.strength ?? 0;   // 0 = no password
      const isWeak = level >= 1 && level <= 2;
      const isReused = !!c.reused;
      if (isWeak) weak += 1;
      if (isReused) reused += 1;
      flags[c.id] = { level, weak: isWeak, reused: isReused };
    })
  );

  // Health score 0–100: start at 100, dock for weak + reused.
  const penalties = total === 0 ? 0 : ((weak * 1.0 + reused * 0.7) / total) * 100;
  const health = total === 0 ? 100 : Math.max(0, Math.round(100 - penalties));

  return { flags, weak, reused, total, health };
};

// ─── Full entries -> the list's summaries (offline copy only) ─────────────────
const hasText = (v) => v != null && String(v).trim() !== '';
const SHOWN_FIELD_TYPES = new Set(['TEXT', 'URL']);

/**
 * The offline copy holds the full entries (GET /api/pm/snapshot, or the list as it was before it
 * lost its secrets). This rebuilds what GET /api/pm/ would have returned from it, by the server's
 * rules, so every screen reads one shape: no secret values, which ones exist, strength (scored on
 * the trimmed password) and reused (another entry has the same trimmed password).
 */
export const summarizeVault = (vault = []) => {
  const counts = new Map();
  vault.forEach((entry) => entry.credentials?.forEach((c) => {
    const p = (c.password ?? '').trim();
    if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
  }));

  return vault.map((entry) => ({
    id: entry.id,
    host: entry.host,
    credentials: (entry.credentials ?? []).map((c) => {
      const p = (c.password ?? '').trim();
      return {
        id: c.id,
        name: c.name,
        type: c.type,
        url: c.url,
        username: c.username,
        hasPassword: p !== '',
        hasPin: hasText(c.pin) && String(c.pin).trim() !== '0',   // "0" was an old client's "no PIN"
        hasNotes: hasText(c.notes),
        strength: scorePassword(p).level,
        reused: p !== '' && (counts.get(p) ?? 0) > 1,
        breached: false,
        customFields: (c.customFields ?? []).map((f) => {
          const fieldType = f.fieldType ?? 'HIDDEN';
          return {
            id: f.id, fieldKey: f.fieldKey, fieldType,
            fieldValue: SHOWN_FIELD_TYPES.has(fieldType) ? f.fieldValue : null,
            hasValue: hasText(f.fieldValue),
          };
        }),
        deletedAt: c.deletedAt ?? null,
      };
    }),
  }));
};
