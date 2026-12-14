import { wordlist } from '@scure/bip39/wordlists/english.js';

// MIT-licensed dictionary: attribution and license are served at /licenses/scure-bip39.txt.
export const WORDS = wordlist;
export const POOLS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{}|;:,.<>?',
};
const SIMILAR = new Set('O0Il1|`\'".,;:');
const NAMES = Object.keys(POOLS);

export class GenerationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GenerationError';
  }
}

function requireRule(condition, message) {
  if (!condition) throw new GenerationError(message);
}

function integer(value, min, max, label) {
  requireRule(Number.isInteger(value) && value >= min && value <= max,
    `${label} must be a whole number from ${min} to ${max}.`);
  return value;
}

function ascii(value, label) {
  requireRule(typeof value === 'string' && /^[\x20-\x7e]*$/.test(value),
    `${label} must contain printable ASCII characters only.`);
  return value;
}

function randomInt(max) {
  if (typeof globalThis.crypto?.getRandomValues !== 'function') {
    throw new GenerationError('Secure randomness is unavailable. Use a current browser over HTTPS.');
  }
  const limit = Math.floor(2 ** 32 / max) * max;
  const data = new Uint32Array(1);
  do {
    globalThis.crypto.getRandomValues(data);
  } while (data[0] >= limit);
  return data[0] % max;
}

const pick = (chars) => chars[randomInt(chars.length)];

function shuffle(chars) {
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars;
}

export function passwordPolicy({
  length = 18, upper = true, lower = true, numbers = true, symbols = true,
  allowedSymbols = POOLS.symbols, excludeCharacters = '', excludeSimilar = false,
  minCounts = {}, firstLetter = false,
} = {}) {
  integer(length, 1, 128, 'Length');
  if (symbols) {
    ascii(allowedSymbols, 'Allowed symbols');
    requireRule(/^[^a-zA-Z0-9\s]*$/.test(allowedSymbols),
      'Allowed symbols cannot include letters, digits or spaces.');
  }
  ascii(excludeCharacters, 'Excluded characters');
  requireRule(typeof excludeSimilar === 'boolean' && typeof firstLetter === 'boolean',
    'Look-alike and first-letter options must be on or off.');
  requireRule(minCounts !== null && typeof minCounts === 'object' && !Array.isArray(minCounts),
    'Minimum counts must be an object.');
  const enabled = { upper, lower, numbers, symbols };
  const excluded = new Set(excludeCharacters);
  if (excludeSimilar) for (const char of SIMILAR) excluded.add(char);
  const pools = NAMES.map(name => {
    requireRule(typeof enabled[name] === 'boolean', `${name} must be on or off.`);
    const min = integer(minCounts[name] ?? (enabled[name] ? 1 : 0), 0, 128, `${name} minimum`);
    requireRule(enabled[name] || min === 0, `Enable ${name} to require characters from that category.`);
    if (!enabled[name]) return null;
    const chars = [...new Set(name === 'symbols' ? allowedSymbols : POOLS[name])]
      .filter(char => !excluded.has(char)).join('');
    requireRule(chars.length > 0, `${name} has no allowed characters.`);
    return { name, chars, min };
  }).filter(Boolean);
  requireRule(pools.length > 0, 'Enable at least one character category.');
  const required = pools.reduce((sum, pool) => sum + pool.min, 0);
  requireRule(required <= length, 'The required character counts exceed the chosen length.');
  const firstPools = pools.filter(pool => ['upper', 'lower'].includes(pool.name) &&
    required - Math.min(pool.min, 1) <= length - 1);
  if (firstLetter) requireRule(firstPools.length > 0,
    'The first-letter rule cannot fit the chosen categories, counts and length.');
  return { length, pools, all: pools.map(pool => pool.chars).join(''), firstLetter, firstPools };
}

function generateFromPasswordPolicy(policy) {
  const first = policy.firstLetter ? pick(policy.firstPools.map(pool => pool.chars).join('')) : '';
  const out = [];
  for (const pool of policy.pools) {
    const count = pool.min - (first && pool.chars.includes(first) ? Math.min(pool.min, 1) : 0);
    for (let i = 0; i < count; i++) out.push(pick(pool.chars));
  }
  while (out.length < policy.length - first.length) out.push(pick(policy.all));
  return first + shuffle(out).join('');
}

export const generatePassword = (options) => generateFromPasswordPolicy(passwordPolicy(options));

export function passphrasePolicy({
  words = 6, separator = '-', capitalize = true, number = true,
} = {}) {
  integer(words, 3, 12, 'Word count');
  ascii(separator, 'Separator');
  requireRule(separator.length <= 1 && !/[a-zA-Z0-9]/.test(separator),
    'Choose no separator or one space/punctuation character.');
  requireRule(typeof capitalize === 'boolean' && typeof number === 'boolean',
    'Capitalisation and number options must be on or off.');
  return { words, separator, capitalize, number };
}

function generateFromPassphrasePolicy({ words, separator, capitalize, number }) {
  const parts = Array.from({ length: words }, () => {
    const word = pick(WORDS);
    return capitalize ? word[0].toUpperCase() + word.slice(1) : word;
  });
  if (number) parts.push(String(randomInt(90) + 10));
  return parts.join(separator);
}

export const generatePassphrase = (options) => generateFromPassphrasePolicy(passphrasePolicy(options));

// Bound the most likely output of seeded category selection plus a shuffle,
// rather than assuming that every policy-compliant string is equally likely.
function passwordBits(length, pools, alphabetSize) {
  const required = pools.reduce((sum, pool) => sum + pool.min, 0);
  let bits = (length - required) * Math.log2(alphabetSize);
  for (let i = 0; i < required; i++) bits += Math.log2(length - i);
  for (const pool of pools) {
    if (pool.min) bits += pool.min *
      (Math.log2(pool.chars.length) - Math.log2(length * pool.min / required));
  }
  return Math.max(0, bits);
}

function passwordEntropy(policy) {
  if (!policy.firstLetter) return passwordBits(policy.length, policy.pools, policy.all.length);
  const candidates = policy.firstPools.map(firstPool => passwordBits(
    policy.length - 1,
    policy.pools.map(pool => ({
      ...pool, min: pool.min - (pool === firstPool ? Math.min(pool.min, 1) : 0),
    })),
    policy.all.length,
  ));
  return Math.log2(policy.firstPools.reduce((sum, pool) => sum + pool.chars.length, 0)) +
    Math.min(...candidates);
}

const wordLengths = WORDS.map(word => word.length);
const wordLengthChoices = Math.max(...wordLengths) - Math.min(...wordLengths) + 1;

export function generateForPolicy(mode, options) {
  if (mode === 'passphrase') {
    const policy = passphrasePolicy(options);
    let entropy = policy.words * Math.log2(WORDS.length) + (policy.number ? Math.log2(90) : 0);
    // Undelimited lowercase words can concatenate to the same output. Bound the
    // possible length partitions instead of crediting every sequence as unique.
    if (!policy.separator && !policy.capitalize) {
      entropy -= (policy.words - 1) * Math.log2(wordLengthChoices);
    }
    return { value: generateFromPassphrasePolicy(policy), bits: Math.floor(entropy), mode };
  }
  requireRule(mode === 'password' || mode === 'pin', 'Unknown generator mode.');
  if (mode === 'pin') {
    integer(options?.length ?? 6, 4, 12, 'PIN length');
    requireRule(typeof (options?.excludeCharacters ?? '') === 'string' &&
      /^[0-9]*$/.test(options?.excludeCharacters ?? ''), 'Excluded PIN digits may contain only 0 to 9.');
  }
  const policy = passwordPolicy(mode === 'pin' ? {
    length: options?.length ?? 6, upper: false, lower: false, symbols: false,
    numbers: true, minCounts: { numbers: 0 }, excludeCharacters: options?.excludeCharacters ?? '',
  } : options);
  return {
    value: generateFromPasswordPolicy(policy), bits: Math.floor(passwordEntropy(policy)), mode,
  };
}
