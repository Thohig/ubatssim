/**
 * What the rooms seen from inside (controlRoom.ts, boatRooms.ts) are made of: an interior item's geometry in the
 * model's local frame, and the light of the deckhead lamps baked into vertex colours, since the rooms have no lights.
 */
import * as THREE from 'three';
import { bodyToLocal } from './coords';
import type { Item } from './interior';

/** The geometry of an item in the model's local frame (as in cutaway.ts). */
export function itemGeometry(item: Pick<Item, 'shape' | 'at'>): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  if (item.shape.type === 'box') {
    const [sx, sy, sz] = item.shape.size;
    g = new THREE.BoxGeometry(sy, sz, sx);
  } else {
    const { radius, length, axis } = item.shape;
    g = new THREE.CylinderGeometry(radius, radius, length, 20);
    if (axis === 'x') g.rotateX(Math.PI / 2);
    else if (axis === 'y') g.rotateZ(Math.PI / 2);
  }
  const at = bodyToLocal(item.at);
  g.translate(at.x, at.y, at.z);
  return g;
}

/**
 * Bakes a lamp in the deckhead into vertex colours: tops lit, sides less, undersides dark. `floor` is the room's
 * deck (body z) and `crown` the pressure hull's radius; `inside` for a surface seen from within.
 */
export function bakeShade(g: THREE.BufferGeometry, color: number, inside: boolean, floor: number, crown: number): void {
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const nrm = g.getAttribute('normal');
  const pos = g.getAttribute('position');
  const base = new THREE.Color(color);
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const s = inside ? -1 : 1;
    const ny = nrm.getY(i) * s;
    const nx = nrm.getX(i) * s;
    // Brighter near the deckhead lamps (local y up), darker low down: local y = −z, 0 at the deck, 1 at the deckhead.
    const height = Math.max(0, Math.min(1, (pos.getY(i) + floor) / (crown + floor)));
    const k = 0.42 + 0.38 * Math.max(0, ny) + 0.12 * Math.abs(nx) - 0.12 * Math.max(0, -ny) + 0.18 * height;
    out[i * 3] = base.r * k;
    out[i * 3 + 1] = base.g * k;
    out[i * 3 + 2] = base.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
}
