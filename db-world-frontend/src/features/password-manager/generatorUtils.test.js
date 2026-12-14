import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GenerationError, WORDS, POOLS, generatePassword, generateForPolicy,
} from './generatorUtils';

afterEach(() => vi.unstubAllGlobals());

describe('generator website policies', () => {
  it('respects each enabled category, exact length and exclusions together', () => {
    for (let mask = 1; mask < 16; mask++) {
      const enabled = Object.fromEntries(Object.keys(POOLS).map((name, i) => [name, !!(mask & (1 << i))]));
      for (let i = 0; i < 10; i++) {
        const value = generatePassword({
          ...enabled, length: 20, excludeSimilar: true, excludeCharacters: '%&',
          allowedSymbols: '!@#_%&',
        });
        expect(value).toHaveLength(20);
        expect(value).not.toMatch(/[O0Il1|%&]/);
        for (const [name, chars] of Object.entries(POOLS)) {
          expect([...value].some(char => chars.includes(char))).toBe(enabled[name]);
        }
      }
    }
  });

  it('honours custom minimum counts and the first-letter rule without truncation', () => {
    for (let i = 0; i < 20; i++) {
      const value = generatePassword({
        length: 8, allowedSymbols: '!!@', firstLetter: true,
        minCounts: { upper: 2, lower: 2, numbers: 2, symbols: 2 },
      });
      expect(value).toMatch(/^[a-zA-Z][a-zA-Z0-9!@]{7}$/);
      expect(value.match(/[A-Z]/g)).toHaveLength(2);
      expect(value.match(/[a-z]/g)).toHaveLength(2);
      expect(value.match(/[0-9]/g)).toHaveLength(2);
      expect(value.match(/[!@]/g)).toHaveLength(2);
    }
  });

  it('allows zero minimums but never credits an impossible first-letter policy', () => {
    const options = {
      length: 2, lower: false, symbols: false, firstLetter: true,
      minCounts: { upper: 0, numbers: 1 },
    };
    expect(generatePassword(options)).toMatch(/^[A-Z][0-9]$/);
    expect(() => generatePassword({ ...options, minCounts: { upper: 0, numbers: 2 } }))
      .toThrow(/first-letter/);
  });

  it.each([
    [{ length: Infinity }, /whole number/],
    [{ length: 2 }, /exceed/],
    [{ length: 18.5 }, /whole number/],
    [{ length: 129 }, /whole number/],
    [{ upper: false, lower: false, numbers: false, symbols: false }, /at least one/],
    [{ allowedSymbols: '' }, /no allowed/],
    [{ allowedSymbols: 'a!' }, /cannot include/],
    [{ excludeCharacters: POOLS.numbers }, /no allowed/],
    [{ minCounts: { symbols: -1 } }, /whole number/],
    [{ minCounts: { symbols: 1 }, symbols: false }, /Enable symbols/],
  ])('rejects invalid policies explicitly: %j', (options, error) => {
    expect(() => generatePassword(options)).toThrow(error);
  });

  it('fails closed without browser cryptographic randomness', () => {
    vi.stubGlobal('crypto', undefined);
    expect(() => generatePassword()).toThrow(GenerationError);
    expect(() => generateForPolicy('passphrase')).toThrow(/Secure randomness/);
  });

  it('ignores inactive symbol settings but validates PIN-only exclusions', () => {
    expect(generatePassword({ symbols: false, allowedSymbols: 'not punctuation' }))
      .toMatch(/^[a-zA-Z0-9]+$/);
    expect(() => generateForPolicy('pin', { excludeCharacters: 'abc' })).toThrow(/PIN digits/);
    expect(() => generateForPolicy('pin', { excludeCharacters: '0123456789' })).toThrow(/no allowed/);
  });

  it('rejects out-of-range RNG values rather than using biased modulo reduction', () => {
    let calls = 0;
    vi.stubGlobal('crypto', { getRandomValues: (data) => {
      data[0] = calls++ === 0 ? 0xffffffff : 0;
      return data;
    } });
    expect(generateForPolicy('pin', { length: 4 }).value).toBe('0000');
    expect(calls).toBeGreaterThan(4);
  });
});

describe('generator-specific entropy', () => {
  it('scores dictionary choices, not passphrase character length or deterministic capitals', () => {
    expect(WORDS).toHaveLength(2048);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    const lower = generateForPolicy('passphrase', { words: 4, number: false, capitalize: false });
    const caps = generateForPolicy('passphrase', { words: 4, number: false, capitalize: true });
    expect(lower.bits).toBe(44);
    expect(caps.bits).toBe(44);
    expect(generateForPolicy('passphrase').bits).toBe(72);
    expect(generateForPolicy('passphrase', { separator: '', capitalize: false }).bits)
      .toBeLessThan(66);
  });

  it('supports passphrase formatting and warns through low PIN entropy', () => {
    const phrase = generateForPolicy('passphrase', {
      words: 3, separator: '_', capitalize: false, number: false,
    });
    expect(phrase.value.split('_')).toHaveLength(3);
    expect(phrase.value.split('_').every(word => WORDS.includes(word))).toBe(true);
    const pin = generateForPolicy('pin', { length: 4 });
    expect(pin.value).toMatch(/^[0-9]{4}$/);
    expect(pin.bits).toBe(13);
    expect(() => generateForPolicy('pin', { length: 2 })).toThrow(/PIN length/);
    expect(() => generateForPolicy('passphrase', { words: 0 })).toThrow(/Word count/);
    expect(() => generateForPolicy('passphrase', { separator: 'abc' })).toThrow(/separator/i);
  });

  it('credits the actual filtered alphabet, not an inferred character class', () => {
    const result = generateForPolicy('password', {
      upper: false, lower: false, symbols: false, length: 10,
      minCounts: { numbers: 0 }, excludeCharacters: '23456789',
    });
    expect(result.value).toMatch(/^[01]{10}$/);
    expect(result.bits).toBe(10);
  });
});
