/**
 * The game in English (src/i18n): every text marked in the code has an English entry, the entries take the values
 * their templates give, and a finished Swedish text finds its way back to its template.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { EN, PARTS } from '../src/i18n/en';
import { fill, resolveLang, setCatalogue, setLang, shown, tr } from '../src/i18n/lang';
import { T, keyOf } from '../src/i18n/mark';
import { acknowledgement } from '../src/control/orders';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

/** Every `T` and `tr` template in the code: its key and where it stands. */
function marked(): { key: string; values: number; at: string }[] {
  const out: { key: string; values: number; at: string }[] = [];
  for (const file of [...files('src'), ...files('server')]) {
    if (file.includes('i18n')) continue;
    const text = readFileSync(file, 'utf8');
    if (!/\b(T|tr)`/.test(text)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      if (ts.isTaggedTemplateExpression(n) && ts.isIdentifier(n.tag) && (n.tag.text === 'T' || n.tag.text === 'tr')) {
        const t = n.template;
        const parts = ts.isNoSubstitutionTemplateLiteral(t) ? [t.text] : [t.head.text, ...t.templateSpans.map((s) => s.literal.text)];
        out.push({ key: keyOf(parts), values: parts.length - 1, at: `${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}` });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}

const slots = (en: string): number => {
  const numbered = [...en.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
  return Math.max(en.split('{}').length - 1, ...numbered, 0);
};

afterEach(() => {
  setLang('sv');
  setCatalogue(EN);
});

describe('the English catalogue', () => {
  const all = marked();

  it('has an entry for every marked text', () => {
    expect(all.length).toBeGreaterThan(300);
    const missing = all.filter((m) => m.key.trim() !== '' && !(m.key in EN)).map((m) => `${m.at}  ${JSON.stringify(m.key)}`);
    expect(missing).toEqual([]);
  });

  it('gives every entry the values its template has, and no more', () => {
    const wrong = Object.entries(EN)
      .filter(([sv, en]) => slots(en) > sv.split('{}').length - 1)
      .map(([sv]) => sv);
    expect(wrong).toEqual([]);
    // A template with values has them in its English too (one may be left out on purpose, never all).
    const dropped = Object.entries(EN)
      .filter(([sv, en]) => sv.includes('{}') && slots(en) === 0 && sv.replace(/\{\}/g, '').trim() !== '')
      .map(([sv]) => sv);
    expect(dropped).toEqual([]);
  });

  it('says the same thing wherever a text stands in two parts', () => {
    const seen = new Map<string, string>();
    const differ: string[] = [];
    for (const part of Object.values(PARTS)) {
      for (const [sv, en] of Object.entries(part)) {
        if (seen.has(sv) && seen.get(sv) !== en) differ.push(`${JSON.stringify(sv)}: ${JSON.stringify(seen.get(sv))} / ${JSON.stringify(en)}`);
        seen.set(sv, en);
      }
    }
    expect(differ).toEqual([]);
  });

  it('has English that is not the Swedish left in place', () => {
    const swedish = Object.entries(EN).filter(([, en]) => /[åäöÅÄÖ]/.test(en.replace(/\b(Kvitholmen|Senja|Skärhamn|Ubåtssim|Bohuslän|Havbåen)\b/g, '')));
    // Proper names may keep their letters; a sentence may not.
    expect(swedish.filter(([, en]) => en.split(' ').length > 3).map(([sv]) => sv)).toEqual([]);
  });
});

describe('the page’s language', () => {
  it('is Swedish only for a browser set to Swedish, unless chosen', () => {
    expect(resolveLang('auto', ['sv-SE', 'en'])).toBe('sv');
    expect(resolveLang('auto', ['sv'])).toBe('sv');
    expect(resolveLang('auto', ['en-US', 'sv'])).toBe('en');
    expect(resolveLang('auto', ['de'])).toBe('en');
    expect(resolveLang('auto', [])).toBe('en');
    expect(resolveLang('sv', ['en-US'])).toBe('sv');
    expect(resolveLang('en', ['sv-SE'])).toBe('en');
  });

  it('marks a text without changing it', () => {
    const depth = 32;
    expect(T`Djup ${depth}, ja`).toBe(`Djup ${depth}, ja`);
    expect(T`a${1}${''}b${null}`).toBe(`a${1}${''}b${null}`);
    expect(T`back\\slash and \`tick\``).toBe('back\\slash and `tick`');
  });

  it('leaves everything as it is in Swedish', () => {
    setLang('sv');
    const line = acknowledgement({ kind: 'setDepth', depth: 32 });
    expect(shown(line)).toBe(line);
    expect(tr`Djup ${32}, ja`).toBe('Djup 32, ja');
  });

  it('turns a finished line into English by its template, values and all', () => {
    setCatalogue({
      'Sonar: ny kontakt {}, bäring {}°.': 'Sonar: new contact {}, bearing {}°.',
      'Kollision med {}. {}': 'Collision with {}. {}',
      'Det sjunker.': 'It is sinking.',
      lastfartyget: 'the freighter',
      '{} av {} spelare': '{2} players, {1} here',
      Djup: 'Depth',
    });
    setLang('en');
    expect(shown('Sonar: ny kontakt S1, bäring 159°.')).toBe('Sonar: new contact S1, bearing 159°.');
    // Values are turned too, and two values side by side are avoided in the code (the split would be a guess).
    expect(shown('Kollision med lastfartyget. Det sjunker.')).toBe('Collision with the freighter. It is sinking.');
    expect(shown('2 av 4 spelare')).toBe('4 players, 2 here');
    expect(shown('Djup')).toBe('Depth');
    expect(shown('1,8')).toBe('1.8');
    expect(shown('Okänd text 1,8')).toBe('Okänd text 1,8');
    expect(tr`Djup`).toBe('Depth');
    expect(tr`${2} av ${4} spelare`).toBe('4 players, 2 here');
    expect(fill('{2}-{1}-{}', ['a', 'b'])).toBe('b-a-a');
  });

  it('gives the orders’ acknowledgements in English', () => {
    setLang('en');
    for (const o of [
      { kind: 'setDepth', depth: 32 },
      { kind: 'setHeading', heading: 45 },
      { kind: 'setSpeed', knots: 6 },
      { kind: 'setSpeed', knots: -3 },
      { kind: 'ping' },
    ] as const) {
      const sv = acknowledgement(o);
      const en = shown(sv);
      expect(en, sv).not.toBe(sv);
      expect(en, sv).not.toMatch(/[åäö]|\bja\b/);
    }
  });
});

describe('the plan line in English', () => {
  afterEach(() => setLang('sv'));

  it('has no Swedish left while turning or with a course that needs way on, whatever the boat does', () => {
    setCatalogue(EN);
    setLang('en');
    const ends = ['. Kursen 090° kräver fart.', ', girar till 090°.'];
    const lines = [
      'I ytläge', 'Svävar på 50 m', 'Svävar mot 50 m med kompenseringen', 'Svävar mot 50 m med kompenseringen, ungefär 5 min',
      'Dyker: fyller huvudballasten, mot periskopdjup', 'Håller 50 m', 'På periskopdjup', 'Går ned till periskopdjup', 'Går upp till ytan',
      'Stiger, ska ned till periskopdjup', 'Sjunker, ska upp till ytan', 'Djuprodret för hand, 45 m', 'Djuprodret för hand, sjunker, 45 m',
      'Djuprodret för hand, stiger, 45 m', 'Blåser huvudballasten för ytläge', 'Nödblåsning: upp till ytan',
    ];
    for (const line of lines) for (const end of ends) expect(shown(line + end)).not.toMatch(/[åäö]|periskopdjup|ytan|Kursen|girar|mot /i);
  });
});
