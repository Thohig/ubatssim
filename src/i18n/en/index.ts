/**
 * The English catalogue: the Swedish template (as written in the code, `{}` for each value) → the English one.
 * One file per part of the code, so that they can be worked on side by side; a key may stand in one file only
 * (tests/i18n.test.ts).
 */
import { CONTROL_A } from './controlA';
import { CONTROL_B } from './controlB';
import { COURSES } from './courses';
import { OTHER } from './other';
import { UI } from './ui';

export const PARTS = { CONTROL_A, CONTROL_B, COURSES, OTHER, UI } as const;

export const EN: Readonly<Record<string, string>> = { ...CONTROL_A, ...CONTROL_B, ...COURSES, ...OTHER, ...UI };
