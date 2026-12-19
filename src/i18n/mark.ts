/**
 * Marks a text the player sees. The game's texts are written in Swedish where they arise, also in the simulation,
 * the crew and the server, and `T` returns exactly the string the template would have given: nothing in the
 * simulation depends on the language (the log lines are part of the determinism test's hash). The mark is what the
 * English catalogue is checked against (tests/i18n.test.ts finds every `T` and `tr` template and wants an entry),
 * and the page turns the Swedish text into English where it is shown (`shown` in lang.ts).
 *
 * No dependencies: every layer may import this.
 */
export function T(strings: TemplateStringsArray, ...args: unknown[]): string {
  let out = strings[0]!;
  for (let i = 0; i < args.length; i++) out += String(args[i]) + strings[i + 1]!;
  return out;
}

/** A template's key in the catalogue: its text with `{}` where the values go. */
export const keyOf = (strings: readonly string[]): string => strings.join('{}');
