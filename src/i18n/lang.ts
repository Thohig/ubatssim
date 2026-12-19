/**
 * The page's language: Swedish, or English when the browser is not set to Swedish (and by the setting).
 *
 * Two ways in, one catalogue (en/index.ts, keyed by the Swedish template with `{}` for its values):
 * - `tr` for the interface's own texts: the template in the page's language.
 * - `shown` for text that comes from the simulation, the crew or the server, which is always Swedish (mark.ts): it
 *   finds the template the text was made from and gives its English. A text with no entry is shown as it is.
 *
 * English templates take the values in order (`{}`) or by number (`{2}`) when the word order differs. Values are
 * turned too (a ship's kind inside a sonar line), and decimal commas become points.
 *
 * Only the page uses this: the simulation and the server never ask for the language.
 */
import { keyOf } from './mark';

export type Lang = 'sv' | 'en';
export type LangSetting = 'auto' | Lang;

let lang: Lang = 'sv';
let exact = new Map<string, string>();
let all = new Map<string, string>();
let patterns: { re: RegExp; en: string; weight: number }[] = [];
const cache = new Map<string, string>();

export const getLang = (): Lang => lang;

export function setLang(l: Lang): void {
  lang = l;
  cache.clear();
}

/** The language for a setting: 'auto' follows the browser (Swedish only when it is set to Swedish). */
export function resolveLang(setting: LangSetting, browser: readonly string[]): Lang {
  if (setting !== 'auto') return setting;
  return (browser[0] ?? '').toLowerCase().startsWith('sv') ? 'sv' : 'en';
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Loads the English catalogue (Swedish template → English template). */
export function setCatalogue(entries: Readonly<Record<string, string>>): void {
  exact = new Map();
  all = new Map(Object.entries(entries));
  patterns = [];
  cache.clear();
  for (const [sv, en] of Object.entries(entries)) {
    if (!sv.includes('{}')) {
      exact.set(sv, en);
      continue;
    }
    const parts = sv.split('{}');
    const re = new RegExp('^' + parts.map(escape).join('([\\s\\S]*?)') + '$');
    patterns.push({ re, en, weight: sv.length - 2 * (parts.length - 1) });
  }
  // The template with the most text of its own first, so that a general one does not take a specific one's line.
  patterns.sort((a, b) => b.weight - a.weight);
}

/** Puts values into an English template: `{}` in order, `{n}` by number (from 1). */
export function fill(en: string, values: readonly string[]): string {
  let next = 0;
  return en.replace(/\{(\d*)\}/g, (_, n: string) => values[n ? Number(n) - 1 : next++] ?? '');
}

const NUMBER = /^[−-]?\d+(,\d+)?( ?[%°])?$/;

function english(text: string, depth: number): string {
  const hit = exact.get(text);
  if (hit !== undefined) return hit;
  if (NUMBER.test(text)) return text.replace(',', '.');
  if (depth > 3) return text;
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (m) return fill(p.en, m.slice(1).map((v) => english(v, depth + 1)));
  }
  // Several sentences in one line: each on its own.
  const parts = text.split(/(?<=[.!?:])\s+/);
  if (parts.length > 1) {
    const out = parts.map((s) => english(s, depth + 1));
    if (out.some((s, i) => s !== parts[i])) return out.join(' ');
  }
  return text;
}

/** A text from the simulation, the crew or the server, in the page's language. */
export function shown(text: string): string {
  if (lang === 'sv' || text === '') return text;
  let out = cache.get(text);
  if (out === undefined) {
    out = english(text, 0);
    if (cache.size > 4000) cache.clear();
    cache.set(text, out);
  }
  return out;
}

/** An interface text in the page's language. */
export function tr(strings: TemplateStringsArray, ...args: unknown[]): string {
  if (lang === 'sv') {
    let out = strings[0]!;
    for (let i = 0; i < args.length; i++) out += String(args[i]) + strings[i + 1]!;
    return out;
  }
  const key = keyOf(strings);
  const values = args.map((a) => (typeof a === 'string' ? shown(a) : String(a)));
  const en = all.get(key);
  if (en !== undefined) return fill(en, values);
  // No entry: the Swedish template, with what could be turned.
  let out = strings[0]!;
  for (let i = 0; i < values.length; i++) out += values[i]! + strings[i + 1]!;
  return out;
}
