import * as THREE from 'three';
import { sssFx } from './fx';
import { Track } from './content';
import { ball, box, cone, cyl, damp, glow, mat, torus } from './helpers';

export type Pose = 'idle' | 'walk' | 'work';

const SKIN = 0xffd3a8;
const HOODIE = 0x7c5cff;
const JEANS = 0x3b5bdb;
const CHROME = { color: 0xcfd8e3, metalness: 0.85, roughness: 0.3 };

/**
 * The little human you steer around. Every implant level bolts something new onto the
 * body, so by the end of the game there is not much human left.
 */
export class PlayerRig {
  readonly root = new THREE.Group();
  private bodyGroup = new THREE.Group();
  private legs: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private extraArms: THREE.Group[] = [];
  private head = new THREE.Group();
  /** parts[track][i] is shown once that track's level is at least i + 1 */
  private parts: Record<Track, THREE.Object3D[][]> = { fingers: [], legs: [], brain: [], eyes: [] };
  /** things an implant replaces, hidden from the given level on */
  private replaced: { obj: THREE.Object3D; track: Track; from: number }[] = [];
  private legMeshes: THREE.Mesh[] = [];
  private handMeshes: THREE.Mesh[] = [];
  private wheels: THREE.Object3D[] = [];
  private spinners: THREE.Object3D[] = [];
  private levels: Record<Track, number> = { fingers: 0, legs: 0, brain: 0, eyes: 0 };
  private squashAmount = 0;
  private hover = 0;
  private phase = 0;

  constructor() {
    this.root.add(this.bodyGroup);
    this.buildLegs();
    this.buildTorso();
    this.buildArms();
    this.buildHead();
    this.setImplants(this.levels);
  }

  private part(track: Track, level: number, obj: THREE.Object3D, parent: THREE.Object3D) {
    (this.parts[track][level - 1] ??= []).push(obj);
    parent.add(obj);
    return obj;
  }

  private buildLegs() {
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.22, 0.8, 0);
      const leg = box(0.28, 0.8, 0.32, mat(JEANS), 0, -0.4, 0);
      const shoe = box(0.32, 0.18, 0.46, mat(0xffffff), 0, -0.74, 0.07);
      hip.add(leg, shoe);
      this.legMeshes.push(leg);
      this.replaced.push({ obj: shoe, track: 'legs', from: 3 });
      // 1: springs
      this.part('legs', 1, torus(0.2, 0.05, glow(0xffd43b, 0.4), 0, -0.55, 0), hip).rotation.x =
        Math.PI / 2;
      this.part('legs', 1, torus(0.2, 0.05, glow(0xffd43b, 0.4), 0, -0.3, 0), hip).rotation.x =
        Math.PI / 2;
      // 2: pistons
      this.part(
        'legs',
        2,
        cyl(0.07, 0.07, 0.6, mat(0xff4d6d, { metalness: 0.6, roughness: 0.3 }), 0, -0.35, -0.22),
        hip,
      );
      // 3: wheels instead of shoes
      const wheel = new THREE.Group();
      const tire = cyl(0.24, 0.24, 0.16, mat(0x1b1b2f), 0, 0, 0, 10);
      tire.rotation.z = Math.PI / 2;
      const hub = cyl(0.1, 0.1, 0.18, glow(0xffd43b, 0.6), 0, 0, 0, 6);
      hub.rotation.z = Math.PI / 2;
      wheel.add(tire, hub, box(0.17, 0.08, 0.4, mat(0xffd43b)));
      wheel.position.set(0, -0.72, 0.02);
      this.part('legs', 3, wheel, hip);
      this.wheels.push(wheel);
      this.bodyGroup.add(hip);
      this.legs.push(hip);
      this.replaced.push({ obj: hip, track: 'legs', from: 4 });
    }
    // 4: no legs at all, just a hover jet
    const jet = new THREE.Group();
    jet.add(cyl(0.42, 0.3, 0.3, mat(CHROME.color, CHROME), 0, 0.62, 0, 10));
    const flame = cone(0.26, 0.7, glow(0x4dd8ff, 2), 0, 0.15, 0);
    flame.rotation.x = Math.PI;
    flame.castShadow = false;
    jet.add(flame);
    this.part('legs', 4, jet, this.bodyGroup);
    this.spinners.push(flame);
    // 5: teleport rings
    for (const y of [0.25, 0.5]) {
      const ring = torus(0.5 - y * 0.3, 0.035, glow(0xe599f7, 2), 0, y, 0);
      ring.rotation.x = Math.PI / 2;
      ring.castShadow = false;
      this.part('legs', 5, ring, this.bodyGroup);
    }
  }

  private buildTorso() {
    const b = this.bodyGroup;
    b.add(box(0.95, 0.9, 0.58, mat(HOODIE), 0, 1.25, 0));
    b.add(box(0.5, 0.26, 0.2, mat(0x6a4be0), 0, 1.72, -0.3)); // hood
    b.add(box(0.5, 0.2, 0.05, mat(0x6a4be0), 0, 1.05, 0.3)); // hoodie pocket
    b.add(cyl(0.02, 0.02, 0.25, mat(0xffffff), -0.12, 1.5, 0.3, 5));
    b.add(cyl(0.02, 0.02, 0.25, mat(0xffffff), 0.12, 1.5, 0.3, 5));
  }

  private buildArms() {
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.62, 1.6, 0);
      shoulder.add(box(0.26, 0.72, 0.28, mat(HOODIE), 0, -0.34, 0));
      const hand = ball(0.17, sssFx(mat(SKIN)), 0, -0.78, 0, 1);
      shoulder.add(hand);
      this.handMeshes.push(hand);
      // 3: extra fingers fanned around the hand
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const finger = box(
          0.05,
          0.22,
          0.05,
          glow(0x4dd8ff, 0.8),
          Math.cos(a) * 0.17,
          -0.93,
          Math.sin(a) * 0.17,
        );
        finger.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
        this.part('fingers', 3, finger, shoulder);
      }
      // 5: quantum sparks orbiting the hand
      const orbit = new THREE.Group();
      orbit.position.y = -0.8;
      orbit.add(
        ball(0.06, glow(0xe599f7, 2.5), 0.32, 0, 0, 0),
        ball(0.06, glow(0xe599f7, 2.5), -0.32, 0, 0, 0),
      );
      this.part('fingers', 5, orbit, shoulder);
      this.spinners.push(orbit);
      this.bodyGroup.add(shoulder);
      this.arms.push(shoulder);

      // 4: a second pair of arms, lower down, made of chrome segments
      const extra = new THREE.Group();
      extra.position.set(side * 0.58, 1.2, 0);
      for (let i = 0; i < 4; i++)
        extra.add(
          ball(
            0.12 - i * 0.012,
            mat(CHROME.color, CHROME),
            side * 0.05 * i,
            -0.18 * i - 0.08,
            0,
            1,
          ),
        );
      extra.add(ball(0.15, glow(0x4dd8ff, 0.9), side * 0.2, -0.8, 0, 1));
      this.part('fingers', 4, extra, this.bodyGroup);
      this.extraArms.push(extra);
    }
  }

  private buildHead() {
    const h = this.head;
    h.position.set(0, 2.06, 0);
    h.add(box(0.76, 0.68, 0.68, sssFx(mat(SKIN))));
    const hair = new THREE.Group();
    hair.add(box(0.8, 0.22, 0.72, mat(0x5c3d2e), 0, 0.38, 0));
    hair.add(box(0.8, 0.3, 0.2, mat(0x5c3d2e), 0, 0.22, -0.3));
    hair.add(box(0.3, 0.12, 0.12, mat(0x5c3d2e), 0.12, 0.3, 0.36));
    h.add(hair);
    this.replaced.push({ obj: hair, track: 'brain', from: 3 });
    const eyes = new THREE.Group();
    eyes.add(
      ball(0.075, mat(0x1b1b2f), -0.18, 0.04, 0.34, 1),
      ball(0.075, mat(0x1b1b2f), 0.18, 0.04, 0.34, 1),
    );
    h.add(eyes);
    this.replaced.push({ obj: eyes, track: 'eyes', from: 2 });
    h.add(box(0.2, 0.05, 0.04, mat(0xc0566b), 0, -0.18, 0.34)); // mouth

    // eyes 1: blue-light glasses
    const glasses = new THREE.Group();
    glasses.add(box(0.27, 0.2, 0.05, glow(0x4dd8ff, 0.9), -0.18, 0.04, 0.38));
    glasses.add(box(0.27, 0.2, 0.05, glow(0x4dd8ff, 0.9), 0.18, 0.04, 0.38));
    glasses.add(box(0.12, 0.04, 0.04, mat(0x1b1b2f), 0, 0.06, 0.38));
    this.part('eyes', 1, glasses, h);
    this.replaced.push({ obj: glasses, track: 'eyes', from: 2 });
    // eyes 2: one big visor
    this.part('eyes', 2, box(0.82, 0.24, 0.14, glow(0xff4d6d, 1.4), 0, 0.05, 0.33), h);
    // eyes 3: third eye
    this.part('eyes', 3, ball(0.1, glow(0x69db7c, 2.5), 0, 0.26, 0.34, 1), h);

    // brain 1: RAM stick jammed in the skull
    const ram = new THREE.Group();
    ram.add(
      box(0.07, 0.34, 0.4, mat(0x2f9e44), 0, 0, 0),
      box(0.08, 0.06, 0.4, mat(0xffd43b, { metalness: 0.7 }), 0, -0.14, 0),
    );
    ram.position.set(0.25, 0.52, -0.05);
    ram.rotation.z = -0.25;
    this.part('brain', 1, ram, h);
    // brain 2: antenna
    const antenna = new THREE.Group();
    antenna.add(
      cyl(0.025, 0.025, 0.6, mat(0x1b1b2f), 0, 0.3, 0, 5),
      ball(0.09, glow(0xff4d6d, 2), 0, 0.64, 0, 1),
    );
    antenna.position.set(-0.24, 0.42, -0.1);
    this.part('brain', 2, antenna, h);
    // brain 3: the brain itself, under glass
    const dome = new THREE.Group();
    const brain = ball(0.33, mat(0xff8fab), 0, 0.36, 0, 1);
    brain.scale.set(1, 0.75, 1);
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0xbfe9ff,
        transparent: true,
        opacity: 0.35,
        roughness: 0.1,
      }),
    );
    glass.position.y = 0.32;
    dome.add(brain, glass, cyl(0.42, 0.42, 0.06, mat(CHROME.color, CHROME), 0, 0.33, 0, 12));
    this.part('brain', 3, dome, h);
    // brain 4: halo
    const halo = torus(0.5, 0.045, glow(0x4dd8ff, 2.5), 0, 0.95, 0);
    halo.rotation.x = Math.PI / 2;
    halo.castShadow = false;
    this.part('brain', 4, halo, h);

    this.bodyGroup.add(h);
  }

  setImplants(levels: Record<Track, number>) {
    this.levels = { ...levels };
    for (const track of Object.keys(this.parts) as Track[]) {
      this.parts[track].forEach((objs, i) => objs.forEach((o) => (o.visible = levels[track] > i)));
    }
    for (const r of this.replaced) r.obj.visible = levels[r.track] < r.from;

    const legMat = levels.legs >= 1 ? mat(CHROME.color, CHROME) : mat(JEANS);
    for (const m of this.legMeshes) m.material = legMat;

    const f = levels.fingers;
    const handMat =
      f >= 6
        ? glow(0xfff3bf, 3)
        : f >= 5
          ? glow(0xe599f7, 1.2)
          : f >= 2
            ? glow(0x4dd8ff, 0.8)
            : f >= 1
              ? glow(0xffa94d, 0.5)
              : sssFx(mat(SKIN));
    const handScale = f >= 6 ? 1.7 : f >= 2 ? 1.25 : 1;
    for (const m of this.handMeshes) {
      m.material = handMat;
      m.scale.setScalar(handScale);
    }
  }

  /** A quick squish when the player mashes a key. */
  squash() {
    this.squashAmount = 1;
  }

  update(dt: number, pose: Pose, energy: number) {
    const L = this.levels;
    const hovering = L.legs >= 4;
    this.phase += dt * (pose === 'walk' ? 11 + L.legs * 2 : pose === 'work' ? 13 + energy * 5 : 2);
    const p = this.phase;

    this.squashAmount = damp(this.squashAmount, 0, 14, dt);
    const sq = this.squashAmount * 0.14;
    this.bodyGroup.scale.set(1 + sq, 1 - sq, 1 + sq);

    this.hover = damp(this.hover, hovering ? 0.35 + Math.sin(p * 0.3) * 0.06 : 0, 6, dt);
    const bob =
      pose === 'walk' && !hovering
        ? Math.abs(Math.sin(p)) * 0.1
        : Math.sin(p) * (pose === 'work' ? 0.025 : 0.015);
    this.bodyGroup.position.y = this.hover + bob;
    this.bodyGroup.rotation.x = pose === 'walk' ? 0.12 + (hovering ? 0.15 : 0) : 0;

    const swing = pose === 'walk' ? Math.sin(p) * (L.legs >= 3 ? 0.15 : 0.7) : 0;
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    if (pose === 'walk') for (const w of this.wheels) w.rotation.x += dt * 18;

    const reach = pose === 'work' ? -1.25 : 0;
    const flail = pose === 'work' ? 0.4 : pose === 'walk' ? 0.6 : 0.05;
    this.arms[0].rotation.x = reach + Math.sin(p + Math.PI) * flail;
    this.arms[1].rotation.x = reach + Math.sin(p) * flail;
    this.extraArms.forEach((a, i) => {
      a.rotation.x =
        (pose === 'work' ? -1.0 : -0.2) +
        Math.sin(p * 1.3 + i * 2) * (pose === 'work' ? 0.45 : 0.15);
      a.rotation.z = (i ? 1 : -1) * 0.35;
    });

    this.head.rotation.z = pose === 'work' ? Math.sin(p * 0.5) * 0.06 : 0;
    this.head.rotation.x = pose === 'work' ? 0.12 : 0;
    for (const s of this.spinners) s.rotation.y += dt * 9;
  }
}
