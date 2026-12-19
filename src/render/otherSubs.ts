/**
 * The other submarines in a shared world: the same model as the player's boat, with only the outer hull and the
 * appendages shown (the inside is never seen from outside). One model per boat, built when it comes and freed when
 * it goes. The fog and the light hide them as they hide the ships.
 */
import * as THREE from 'three';
import type { SubmarineConfig } from '../sim/config/submarine';
import type { Mat3 } from '../sim/math/mat';
import type { Vec3 } from '../sim/math/vec3';
import { nedToThree, rotationToThree } from './coords';
import { disposeTree } from './dispose';
import { modelHull } from './hullParts';
import { buildSubmarineModel, updateSubmarineModel, type SubmarineModel } from './submarineModel';

/** Another boat as the view needs it. */
export interface OtherSubState {
  /** Its id in the world, to keep its model from frame to frame. */
  id: string;
  position: Vec3;
  rotation: Mat3;
  rudder: number;
  sternPlanes: number;
  propellerAngle: number;
  periscope: number;
  snorkel: number;
  radar: number;
}

export class OtherSubsView {
  private readonly models = new Map<string, SubmarineModel>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly cfg: SubmarineConfig,
  ) {}

  /** Places every other boat; builds the new ones and frees the ones that are gone. */
  update(others: readonly OtherSubState[]): void {
    const seen = new Set<string>();
    for (const o of others) {
      seen.add(o.id);
      let m = this.models.get(o.id);
      if (!m) {
        m = buildSubmarineModel(this.cfg);
        modelHull(m);
        for (const layer of [m.layers.pressureHull, m.layers.tanks, m.layers.compartments]) layer.visible = false;
        this.scene.add(m.root);
        this.models.set(o.id, m);
      }
      nedToThree(o.position, m.root.position);
      rotationToThree(o.rotation, m.root.quaternion);
      const c = this.cfg;
      updateSubmarineModel(m, o.rudder, o.sternPlanes, o.propellerAngle, o.periscope, c.periscope.extension, o.snorkel, c.snorkel.extension, o.radar, c.radar.extension);
    }
    for (const [id, m] of this.models) {
      if (seen.has(id)) continue;
      this.scene.remove(m.root);
      disposeTree(m.root);
      this.models.delete(id);
    }
  }

  /** Number of other boats drawn (for the tests and `?perf`). */
  get count(): number {
    return this.models.size;
  }

  /** Frees every model (a new game). */
  clear(): void {
    this.update([]);
  }
}
