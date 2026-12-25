import * as THREE from 'three';
import { fmt } from './format';
import { box, damp, glow, mat } from './helpers';
import { Pose } from './player';

const SHELLS = [0xd8cdb8, 0x2b2f4a, 0x1b1b2f, 0xdfe6ee, 0x364fc7];
const MAX_CUBES = 60;
const CODE_COLORS = [0x69db7c, 0x51cf66, 0x8ce99a];
const BUILD_COLORS = [0xffd43b, 0xfcc419, 0xffe066];

/**
 * The laptop you carry everything around on, held out in front of you. Whatever is loaded on
 * it is stacked on the keyboard as little cubes: green for untested code, gold for tested builds.
 */
export class LaptopModel {
  readonly group = new THREE.Group();
  private shellMat = mat(SHELLS[0]);
  private rgb = glow(0xff4d6d, 2);
  private strip: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private cargo: THREE.InstancedMesh;
  private key = '';
  private bounce = 0;
  private phase = 0;

  constructor() {
    const g = this.group;
    g.add(box(0.48, 0.028, 0.32, this.shellMat));
    g.add(box(0.42, 0.004, 0.2, mat(0x343a55), 0, 0.016, -0.02)); // keyboard
    this.strip = box(0.49, 0.012, 0.33, this.rgb, 0, -0.012, 0);
    g.add(this.strip);
    const lid = new THREE.Group();
    lid.position.set(0, 0.014, -0.16);
    lid.rotation.x = -0.75;
    lid.add(box(0.48, 0.32, 0.018, this.shellMat, 0, 0.16, 0));
    this.canvas.width = 256;
    this.canvas.height = 160;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.275),
      new THREE.MeshBasicMaterial({ map: this.tex }),
    );
    screen.position.set(0, 0.16, 0.0095);
    lid.add(screen);
    g.add(lid);

    this.cargo = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.044, 0.044, 0.044),
      new THREE.MeshStandardMaterial({ roughness: 0.6, flatShading: true }),
      MAX_CUBES,
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < MAX_CUBES; i++) {
      const layer = Math.floor(i / 15);
      dummy.position.set(
        ((i % 5) - 2) * 0.05,
        0.04 + layer * 0.046,
        ((Math.floor(i / 5) % 3) - 1) * 0.05 + 0.03,
      );
      dummy.rotation.y = ((i * 37) % 10) * 0.03 - 0.15;
      dummy.updateMatrix();
      this.cargo.setMatrixAt(i, dummy.matrix);
      this.cargo.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.cargo.count = 0;
    this.cargo.frustumCulled = false;
    g.add(this.cargo);
    g.traverse((o) => (o.castShadow = false));
    this.set(0, 0, 0, 1, true, '0');
  }

  /**
   * `carrying` is false once the network does the hauling. The laptop has nothing left to hold,
   * so its screen becomes what a founder's laptop really is: a dashboard to stare at.
   */
  set(tier: number, code: number, builds: number, cap: number, carrying: boolean, dash: string) {
    const load = code + builds;
    const key = [
      tier,
      Math.floor(code),
      Math.floor(builds),
      cap,
      carrying,
      carrying || dash,
    ].join();
    if (key === this.key) return;
    const grew = load > Number(this.key.split(',')[1] ?? 0) + Number(this.key.split(',')[2] ?? 0);
    this.key = key;
    if (grew) this.bounce = 1;
    this.shellMat.color.setHex(SHELLS[Math.min(tier, SHELLS.length - 1)]);
    this.strip.visible = tier === 2 || tier === 4;

    const n = load < 0.5 ? 0 : Math.max(1, Math.round((MAX_CUBES * load) / cap));
    const nCode = load > 0 ? Math.round((n * code) / load) : 0;
    for (let i = 0; i < n; i++) {
      const palette = i < nCode ? CODE_COLORS : BUILD_COLORS;
      this.cargo.setColorAt(i, new THREE.Color(palette[i % 3]));
    }
    this.cargo.count = n;
    if (this.cargo.instanceColor) this.cargo.instanceColor.needsUpdate = true;

    const c = this.canvas.getContext('2d')!;
    const full = load >= cap * 0.999;
    c.fillStyle = full ? '#3b1020' : '#10142b';
    c.fillRect(0, 0, 256, 160);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (!carrying) {
      c.fillStyle = '#9aa5ce';
      c.font = 'bold 17px monospace';
      c.fillText('● LIVE  apps / min', 128, 30);
      c.fillStyle = '#63e6be';
      c.font = 'bold 52px monospace';
      c.fillText(dash, 128, 80, 232);
      // a chart that only ever goes up and to the right
      c.strokeStyle = '#63e6be';
      c.lineWidth = 4;
      c.beginPath();
      [136, 131, 133, 126, 128, 119, 121, 112].forEach((y, i) =>
        i ? c.lineTo(24 + i * 30, y) : c.moveTo(24, y),
      );
      c.stroke();
    } else {
      c.fillStyle = full ? '#ff8fab' : '#e9ecef';
      c.font = 'bold 44px monospace';
      c.fillText(`${fmt(Math.floor(load))}/${fmt(cap)}`, 128, 50);
      c.fillStyle = '#343a55';
      c.fillRect(24, 84, 208, 18);
      c.fillStyle = '#69db7c';
      c.fillRect(24, 84, (208 * code) / cap, 18);
      c.fillStyle = '#ffd43b';
      c.fillRect(24 + (208 * code) / cap, 84, (208 * builds) / cap, 18);
      c.font = 'bold 18px monospace';
      c.fillStyle = full ? '#ff8fab' : '#9aa5ce';
      c.fillText(
        full
          ? 'FULL! GO GO GO'
          : load < 0.5
            ? 'empty'
            : `${fmt(Math.floor(code))} fresh  ${fmt(Math.floor(builds))} tested`,
        128,
        130,
      );
    }
    this.tex.needsUpdate = true;
  }

  update(dt: number, pose: Pose, t: number) {
    this.phase += dt * (pose === 'walk' ? 9 : 1.5);
    this.bounce = damp(this.bounce, 0, 10, dt);
    const sway = pose === 'walk' ? 1 : 0.15;
    this.group.position.set(
      Math.sin(this.phase) * 0.012 * sway,
      -0.37 + Math.abs(Math.sin(this.phase)) * 0.012 * sway - this.bounce * 0.025,
      -0.74,
    );
    this.group.scale.setScalar(0.44);
    this.group.rotation.set(0.55, 0, Math.sin(this.phase) * 0.02 * sway);
    this.rgb.emissive.setHSL((t * 0.25) % 1, 1, 0.5);
    this.rgb.color.copy(this.rgb.emissive);
  }
}
