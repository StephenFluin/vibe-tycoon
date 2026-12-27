import * as THREE from 'three';
import { sssFx } from './fx';
import { ball, box, damp, glow, mat } from './helpers';
import { Pose } from './player';

const SKIN = 0xffd3a8;
const SLEEVE = 0x7c5cff;
const CHROME = { color: 0xcfd8e3, metalness: 0.85, roughness: 0.3 };

interface Hand {
  root: THREE.Group;
  side: number;
  palm: THREE.Mesh;
  fingers: THREE.Mesh[];
  extraFingers: THREE.Mesh[];
  knuckles: THREE.Object3D[];
  orbit: THREE.Group;
  light: THREE.Mesh;
  thumb: THREE.Mesh;
}

/**
 * Your own hands, as seen from inside your own head. Drawn in a separate pass on top of the
 * world so they never clip into a desk. Finger implants change what is on the end of your arms.
 */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.05, 10);
  private hands: Hand[] = [];
  private spareArms: Hand[] = [];
  private level = -1;
  private phase = 0;
  private raise = 0;
  private slam = 0;

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a6ff, 1.6));
    const key = new THREE.DirectionalLight(0xfff1d6, 2);
    key.position.set(1, 3, 2);
    this.scene.add(key);
    for (const side of [-1, 1]) {
      this.hands.push(this.buildHand(side, false));
      this.spareArms.push(this.buildHand(side, true));
    }
    this.setFingers(0);
  }

  private buildHand(side: number, spare: boolean): Hand {
    const root = new THREE.Group();
    const sleeve = spare ? mat(CHROME.color, CHROME) : mat(SLEEVE);
    // forearm runs back toward the camera
    const arm = box(0.14, 0.14, 0.5, sleeve, 0, 0, 0.3);
    const cuff = box(0.17, 0.17, 0.06, mat(spare ? 0x4dd8ff : 0x6a4be0), 0, 0, 0.06);
    root.add(arm, cuff);
    const palm = box(0.17, 0.07, 0.17, sssFx(mat(SKIN)), 0, 0, -0.06);
    root.add(palm);
    const fingers: THREE.Mesh[] = [];
    const extraFingers: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      // four normal fingers in the middle, one bonus finger on each end
      const extra = i === 0 || i === 5;
      const f = box(0.032, 0.04, 0.13, sssFx(mat(SKIN)), (i - 2.5) * 0.043, 0, -0.145);
      // pivot at the knuckle so the finger curls instead of spinning
      f.geometry.translate(0, 0, -0.065);
      root.add(f);
      (extra ? extraFingers : fingers).push(f);
    }
    const thumb = box(0.04, 0.04, 0.1, sssFx(mat(SKIN)), -side * 0.11, -0.01, -0.1);
    thumb.rotation.y = side * 0.6;
    root.add(thumb);
    const knuckles = [0, 1, 2, 3].map((i) => {
      const k = box(0.03, 0.02, 0.03, glow(0xffa94d, 2), (i - 1.5) * 0.043, 0.04, -0.13);
      root.add(k);
      return k;
    });
    const orbit = new THREE.Group();
    orbit.position.z = -0.12;
    orbit.add(
      ball(0.025, glow(0xe599f7, 3), 0.2, 0, 0, 0),
      ball(0.025, glow(0xe599f7, 3), -0.2, 0, 0, 0),
    );
    root.add(orbit);
    const light = ball(0.13, glow(0xfff3bf, 3), 0, 0, -0.12, 2);
    root.add(light);
    for (const m of [arm, cuff, palm, thumb, light, ...fingers, ...extraFingers])
      m.castShadow = false;
    this.scene.add(root);
    return { root, side, palm, fingers, extraFingers, knuckles, orbit, light, thumb };
  }

  /** Re-dresses the hands for a finger implant level (0 = factory-original human). */
  setFingers(level: number) {
    if (level === this.level) return;
    this.level = level;
    const fingerMat = level >= 2 ? mat(CHROME.color, CHROME) : sssFx(mat(SKIN));
    const tipMat =
      level >= 5 ? glow(0xe599f7, 1.5) : level >= 2 ? glow(0x4dd8ff, 1.2) : sssFx(mat(SKIN));
    for (const h of [...this.hands, ...this.spareArms]) {
      const spare = this.spareArms.includes(h);
      h.root.visible = !spare || level >= 4;
      const pureLight = level >= 6 && !spare;
      for (const k of h.knuckles) k.visible = level >= 1 && !pureLight;
      for (const f of [...h.fingers, ...h.extraFingers])
        f.material = spare || level >= 2 ? tipMat : fingerMat;
      h.palm.material = spare || level >= 2 ? mat(CHROME.color, CHROME) : sssFx(mat(SKIN));
      h.palm.visible = h.thumb.visible = !pureLight;
      for (const f of h.fingers) f.visible = !pureLight;
      for (const f of h.extraFingers) f.visible = level >= 3 && !pureLight;
      h.thumb.material = h.palm.material;
      h.orbit.visible = level >= 5;
      h.light.visible = pureLight;
    }
  }

  /** Both hands slam down: one mash of the keyboard. */
  mash() {
    this.slam = 1;
  }

  update(dt: number, pose: Pose, aspect: number, jitter: number) {
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    const working = pose === 'work';
    this.phase += dt * (working ? 17 + this.level * 2 : pose === 'walk' ? 9 : 1.5);
    const p = this.phase;
    this.raise = damp(this.raise, working ? 1 : 0, 9, dt);
    this.slam = damp(this.slam, 0, 16, dt);
    // on tall screens pull the hands in so they stay on screen
    const spread = Math.min(0.36, 0.22 + aspect * 0.09);

    const place = (h: Hand, i: number, spare: boolean) => {
      const s = h.side;
      const walkSway = pose === 'walk' ? Math.sin(p + (s > 0 ? Math.PI : 0)) : 0;
      const restY = spare ? -0.62 : -0.52;
      const workY = spare ? -0.44 : -0.36;
      const type = working ? Math.sin(p * (spare ? 1.3 : 1) + i * 2.1) * 0.02 : 0;
      h.root.position.set(
        s * (spread + (spare ? 0.2 : 0)) + (Math.random() - 0.5) * jitter * 0.012,
        restY +
          (workY - restY) * this.raise +
          walkSway * 0.03 +
          type -
          this.slam * 0.05 +
          Math.sin(p * 0.3 + i) * 0.006,
        -0.76 - this.raise * 0.05 + walkSway * 0.04,
      );
      h.root.rotation.set(
        0.45 - this.raise * 0.25 - this.slam * 0.2,
        -s * (0.12 + (spare ? 0.25 : 0)),
        s * 0.05,
      );
      const all = [...h.fingers, ...h.extraFingers];
      all.forEach((f, j) => {
        f.rotation.x = working ? Math.max(0, Math.sin(p * 1.7 + j * 1.9 + i)) * -0.9 : -0.25;
      });
      h.root.scale.setScalar(0.82);
      h.orbit.rotation.z += dt * 8;
      h.light.scale.setScalar(1 + Math.sin(p * 0.8 + i) * 0.12);
    };
    this.hands.forEach((h, i) => place(h, i, false));
    this.spareArms.forEach((h, i) => place(h, i + 2, true));
  }
}
