// The boats' names, drawn by the server ("U Sälen"), so that no free text goes between players who do not know
// each other. Outside the simulation: src/sim and src/control stay without randomness.
import { randomInt } from 'node:crypto';

/** Animals of the sea and the coast, in the definite form, as Swedish submarines are named. */
export const BOAT_NAMES = [
  'Sälen', 'Valen', 'Delfinen', 'Tumlaren', 'Hajen', 'Uttern', 'Gäddan', 'Laxen', 'Torsken', 'Makrillen',
  'Sillen', 'Ålen', 'Rockan', 'Hummern', 'Krabban', 'Bläckfisken', 'Maneten', 'Sjöstjärnan', 'Spiggen', 'Abborren',
  'Gösen', 'Simpan', 'Kummeln', 'Piggvaren', 'Flundran', 'Sjöhästen', 'Valrossen', 'Narvalen', 'Späckhuggaren', 'Ejdern',
  'Skarven', 'Lommen', 'Alkan', 'Tärnan', 'Måsen', 'Havsörnen', 'Sjöormen', 'Najaden', 'Neptun', 'Triton',
];

/**
 * A name no one in the world has. `random(n)` gives an integer 0 ≤ x < n (for the tests). When all are taken (many
 * more connections than names) a number is added: "U Sälen 2".
 */
export function randomBoatName(taken: ReadonlySet<string>, random: (n: number) => number = randomInt): string {
  const free = BOAT_NAMES.filter((n) => !taken.has(`U ${n}`));
  if (free.length) return `U ${free[random(free.length)]!}`;
  const base = `U ${BOAT_NAMES[random(BOAT_NAMES.length)]!}`;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
