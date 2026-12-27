import * as THREE from 'three';
import { solid } from './collision';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sssFx } from './fx';
import { fuse } from './fuse';
import { ball, box, cone, cyl, eye, glow, label, Label, mat, torus } from './helpers';

export interface Prop {
  group: THREE.Group;
  /** `activity` is roughly 0..1: how busy this thing currently is */
  update(dt: number, t: number, activity: number): void;
}

const WOOD = 0xd9a066;
const DARK = 0x1b1b2f;

function deskLegs(g: THREE.Group, w: number, d: number, h: number, color: number) {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      g.add(box(0.14, h, 0.14, mat(color), (sx * w) / 2, h / 2, (sz * d) / 2));
}

// ------------------------------------------------------------------ stations

/**
 * An endless chat with the model, as abstract bars: your prompts on the right, its essays on the
 * left. The BUILD monitor scrolls through it, and so does every Code Monkey's laptop.
 */
let sharedChat: HTMLCanvasElement | null = null;
function chatCanvas(): HTMLCanvasElement {
  if (sharedChat) return sharedChat;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#10142b';
  ctx.fillRect(0, 0, 256, 1024);
  const bar = (x: number, y: number, w: number, color: string, h = 7) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 3);
    ctx.fill();
  };
  let y = 14;
  while (y < 1024 - 40) {
    // you: one or two short lines in a coloured bubble, right-aligned
    const lines = 1 + Math.floor(Math.random() * 2);
    const bw = 90 + Math.random() * 90;
    ctx.fillStyle = '#5f3dc4';
    ctx.beginPath();
    ctx.roundRect(246 - bw, y, bw, lines * 13 + 10, 9);
    ctx.fill();
    for (let l = 0; l < lines; l++)
      bar(246 - bw + 10, y + 7 + l * 13, bw - 20 - (l ? Math.random() * 40 : 0), '#e5dbff');
    y += lines * 13 + 24;
    // the model: a paragraph or two of grey, sometimes a list, sometimes a code block
    const paras = 1 + Math.floor(Math.random() * 2);
    for (let p = 0; p < paras; p++) {
      if (Math.random() < 0.3) {
        ctx.fillStyle = '#1b2140';
        const h = 12 * 3 + 12;
        ctx.beginPath();
        ctx.roundRect(10, y, 214, h, 6);
        ctx.fill();
        for (let l = 0; l < 3; l++)
          bar(
            20 + (l % 2) * 14,
            y + 8 + l * 12,
            60 + Math.random() * 100,
            ['#69db7c', '#4dd8ff', '#ffd43b'][l],
            6,
          );
        y += h + 10;
      } else {
        const n = 2 + Math.floor(Math.random() * 4);
        const bullets = Math.random() < 0.4;
        for (let l = 0; l < n; l++) {
          const last = l === n - 1;
          if (bullets) bar(12, y + l * 13 + 1, 5, '#9aa5ce', 5);
          bar(
            bullets ? 24 : 10,
            y + l * 13,
            (bullets ? 190 : 210) *
              (last ? 0.35 + Math.random() * 0.4 : 0.85 + Math.random() * 0.15),
            '#c3c9e6',
          );
        }
        y += n * 13 + 10;
      }
    }
    y += 16;
  }
  sharedChat = canvas;
  return canvas;
}

/** A fresh texture over the shared chat canvas, so each screen can scroll on its own. */
function chatTexture(repeatY: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(chatCanvas());
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(1, repeatY);
  tex.offset.y = Math.random();
  return tex;
}

export function codeDesk(): Prop {
  const g = new THREE.Group();
  g.add(box(3.2, 0.16, 1.4, mat(WOOD), 0, 1.0, 0));
  deskLegs(g, 2.8, 1.0, 0.95, 0xb07d48);
  // a gloriously chunky CRT
  g.add(box(1.9, 1.3, 0.9, mat(0xefe6d5), 0, 1.85, -0.25));
  g.add(box(0.7, 0.2, 0.6, mat(0xd8cdb8), 0, 1.15, -0.25));
  const tex = chatTexture(0.32);
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.0),
    new THREE.MeshBasicMaterial({ map: tex }),
  );
  screen.position.set(0, 1.88, 0.205);
  g.add(screen);
  // the input box stays put while the chat scrolls behind it
  const input = document.createElement('canvas');
  input.width = 256;
  input.height = 40;
  const ic = input.getContext('2d')!;
  const drawInput = (cursor: boolean, busy: boolean) => {
    ic.fillStyle = '#10142b';
    ic.fillRect(0, 0, 256, 40);
    ic.fillStyle = '#1e2447';
    ic.beginPath();
    ic.roundRect(8, 6, 240, 28, 14);
    ic.fill();
    ic.strokeStyle = '#4dd8ff';
    ic.lineWidth = 2;
    ic.stroke();
    ic.fillStyle = '#9aa5ce';
    ic.beginPath();
    ic.roundRect(20, 16, busy ? 120 + Math.random() * 80 : 0, 8, 4);
    ic.fill();
    if (cursor) ic.fillRect(busy ? 150 : 20, 12, 3, 16);
    // the send button
    ic.fillStyle = '#4dd8ff';
    ic.beginPath();
    ic.arc(232, 20, 9, 0, Math.PI * 2);
    ic.fill();
  };
  drawInput(true, false);
  const inputTex = new THREE.CanvasTexture(input);
  inputTex.colorSpace = THREE.SRGBColorSpace;
  const inputBar = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 0.16),
    new THREE.MeshBasicMaterial({ map: inputTex }),
  );
  inputBar.position.set(0, 1.46, 0.206);
  g.add(inputBar);
  let blink = 0;
  let lastCursor = true;
  g.add(box(1.2, 0.08, 0.42, mat(0x343a55), 0, 1.12, 0.38)); // keyboard
  g.add(cyl(0.13, 0.11, 0.26, mat(0xff6b6b), 1.25, 1.21, 0.3)); // mug
  // energy drink tower
  for (let i = 0; i < 3; i++)
    g.add(
      cyl(
        0.09,
        0.09,
        0.3,
        mat([0x69db7c, 0x4dd8ff, 0xffd43b][i], { metalness: 0.5 }),
        -1.3,
        1.23 + i * 0.3,
        0.1 - i * 0.02,
      ),
    );
  return {
    group: g,
    update(dt, t, activity) {
      tex.offset.y -= dt * activity * 0.35;
      // cursor blinks when idle; while you prompt, a half-typed line sits in the box
      blink += dt;
      const cursor = activity > 0.02 ? Math.sin(t * 20) > 0 : Math.sin(t * 4) > 0;
      if (cursor !== lastCursor || blink > 0.25) {
        blink = 0;
        lastCursor = cursor;
        drawInput(cursor, activity > 0.02);
        inputTex.needsUpdate = true;
      }
    },
  };
}

export function testBench(): Prop {
  const g = new THREE.Group();
  g.add(box(3.2, 0.16, 1.4, mat(0xf1f3f5), 0, 1.0, 0));
  deskLegs(g, 2.8, 1.0, 0.95, 0xadb5bd);
  const flasks: THREE.Object3D[] = [];
  [0x69db7c, 0xff8fab, 0xffd43b].forEach((c, i) => {
    const f = new THREE.Group();
    f.add(cone(0.3, 0.55, glow(c, 0.5), 0, 0.28, 0, 10));
    f.add(cyl(0.08, 0.08, 0.3, mat(0xdff3ff, { transparent: true, opacity: 0.6 }), 0, 0.65, 0, 8));
    f.position.set(-1.1 + i * 0.6, 1.08, -0.15);
    g.add(f);
    flasks.push(f);
  });
  // the bug, safely (?) in a jar
  const jar = cyl(
    0.42,
    0.42,
    0.8,
    new THREE.MeshStandardMaterial({
      color: 0xbfe9ff,
      transparent: true,
      opacity: 0.3,
      roughness: 0.1,
    }),
    1.0,
    1.5,
    -0.1,
    12,
  );
  jar.castShadow = false;
  g.add(jar, cyl(0.45, 0.45, 0.08, mat(0xff6b6b), 1.0, 1.94, -0.1, 12));
  const bug = new THREE.Group();
  bug.add(
    ball(0.2, mat(0xe03131), 0, 0, 0, 1),
    eye(0.08, -0.09, 0.08, 0.14),
    eye(0.08, 0.09, 0.08, 0.14),
  );
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++)
      bug.add(box(0.2, 0.03, 0.03, mat(DARK), s * 0.22, -0.08, -0.1 + i * 0.1));
  bug.position.set(1.0, 1.4, -0.1);
  g.add(bug);
  // pass/fail lamp
  g.add(cyl(0.05, 0.05, 1.3, mat(DARK), 0.2, 1.7, -0.45, 6));
  const lampMat = glow(0x69db7c, 0.3);
  g.add(ball(0.2, lampMat, 0.2, 2.45, -0.45, 1));
  return {
    group: g,
    update(_dt, t, activity) {
      flasks.forEach((f, i) => f.scale.setScalar(1 + Math.sin(t * 9 + i * 2) * 0.08 * activity));
      bug.position.y = 1.4 + Math.abs(Math.sin(t * 5)) * 0.25 * (0.3 + activity);
      bug.rotation.y = Math.sin(t * 3) * 1.2;
      lampMat.emissiveIntensity = 0.3 + activity * (1.2 + Math.sin(t * 12) * 0.8);
    },
  };
}

export interface LabProp extends Prop {
  setTier(tier: number): void;
  setTraining(on: boolean): void;
}

const TIER_COLORS = [
  0xced4da, 0xff8fab, 0xffa94d, 0xffd43b, 0x69db7c, 0x4dd8ff, 0xb197fc, 0xe599f7, 0xffffff,
];

export function modelLab(): LabProp {
  const g = new THREE.Group();
  g.add(cyl(1.35, 1.55, 0.5, mat(0x5f3dc4), 0, 0.25, 0, 10));
  g.add(cyl(1.25, 1.25, 0.14, mat(0x343a55), 0, 3.3, 0, 10));
  const jar = cyl(
    1.2,
    1.2,
    2.7,
    new THREE.MeshStandardMaterial({
      color: 0xbfe9ff,
      transparent: true,
      opacity: 0.22,
      roughness: 0.05,
      side: THREE.DoubleSide,
    }),
    0,
    1.9,
    0,
    14,
  );
  jar.castShadow = false;
  jar.receiveShadow = false;
  g.add(jar);
  // a lumpy brain
  const geo = new THREE.IcosahedronGeometry(0.75, 2);
  const pos = geo.attributes['position'];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const bump = 1 + 0.13 * Math.sin(x * 9) * Math.cos(y * 8 + z * 7);
    pos.setXYZ(i, x * bump * (1 - 0.12 * Math.exp(-x * x * 40)), y * bump * 0.85, z * bump * 1.1);
  }
  geo.computeVertexNormals();
  const brainMat = mat(TIER_COLORS[0], { emissive: TIER_COLORS[0], emissiveIntensity: 0.15 });
  const brain = new THREE.Mesh(geo, brainMat);
  brain.castShadow = true;
  const holder = new THREE.Group();
  holder.position.y = 1.8;
  holder.add(brain);
  holder.add(eye(0.16, -0.25, 0.1, 0.72), eye(0.16, 0.25, 0.1, 0.72));
  g.add(holder);
  const halo = torus(1.0, 0.05, glow(0xffffff, 2), 0, 0, 0);
  halo.rotation.x = Math.PI / 2;
  halo.castShadow = false;
  halo.visible = false;
  holder.add(halo);
  const light = new THREE.PointLight(0xffffff, 0, 9);
  light.position.y = 2;
  g.add(light);
  // cables snaking out
  for (let i = 0; i < 4; i++) {
    const cable = box(
      0.12,
      0.1,
      1.3,
      mat([0xff6b6b, 0xffd43b, 0x4dd8ff, 0x69db7c][i]),
      -1.2 + i * 0.8,
      0.06,
      -1.6,
    );
    cable.rotation.y = (i - 1.5) * 0.25;
    g.add(cable);
  }
  let tier = 0;
  let training = false;
  return {
    group: g,
    setTier(t) {
      tier = t;
      const c = TIER_COLORS[Math.min(t, TIER_COLORS.length - 1)];
      brainMat.color.setHex(c);
      brainMat.emissive.setHex(c);
      light.color.setHex(c);
      halo.visible = t >= 5;
    },
    setTraining(on) {
      training = on;
    },
    update(dt, t) {
      const target = 0.55 + tier * 0.085;
      const pulse = training ? 1 + Math.sin(t * 14) * 0.08 : 1 + Math.sin(t * 2) * 0.02;
      holder.scale.setScalar(target * pulse);
      holder.rotation.y += dt * (training ? 5 : 0.4);
      holder.position.y = 1.85 + Math.sin(t * 1.6) * 0.1;
      brainMat.emissiveIntensity = (training ? 0.7 + Math.sin(t * 14) * 0.3 : 0.15) + tier * 0.05;
      light.intensity = (training ? 14 : 3) * Math.min(1, tier / 3 + (training ? 1 : 0));
      halo.rotation.z += dt * 2;
    },
  };
}

export function shipPad(): Prop {
  const g = new THREE.Group();
  g.add(cyl(1.9, 2.1, 0.3, mat(0x868e96), 0, 0.15, 0, 12));
  const stripe = torus(1.6, 0.1, mat(0xffd43b), 0, 0.32, 0);
  stripe.rotation.x = Math.PI / 2;
  g.add(stripe);
  const rocket = new THREE.Group();
  rocket.add(cyl(0.42, 0.5, 1.7, mat(0xffffff), 0, 1.35, 0, 10));
  rocket.add(cone(0.42, 0.8, mat(0xff4d6d), 0, 2.6, 0, 10));
  rocket.add(ball(0.2, glow(0x4dd8ff, 0.6), 0, 1.7, 0.4, 1));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const fin = box(0.12, 0.7, 0.5, mat(0xff4d6d), Math.sin(a) * 0.55, 0.75, Math.cos(a) * 0.55);
    fin.rotation.y = a;
    rocket.add(fin);
  }
  const flame = cone(0.32, 0.9, glow(0xffa94d, 2.5), 0, 0.05, 0);
  flame.rotation.x = Math.PI;
  flame.castShadow = false;
  rocket.add(flame);
  rocket.position.y = 0.3;
  g.add(rocket);
  // the big red button
  g.add(cyl(0.35, 0.4, 0.9, mat(0x343a55), 0, 0.45, 1.75, 8));
  const button = cyl(0.3, 0.3, 0.16, glow(0xff4d6d, 0.5), 0, 0.98, 1.75, 10);
  g.add(button);
  return {
    group: g,
    update(_dt, t, activity) {
      rocket.position.y = 0.3 + activity * (0.25 + Math.sin(t * 30) * 0.04);
      rocket.rotation.z = Math.sin(t * 23) * 0.03 * activity;
      flame.visible = activity > 0.02;
      flame.scale.set(1, 0.6 + activity + Math.sin(t * 40) * 0.2, 1);
      button.position.y = 0.98 - (activity > 0.02 ? Math.abs(Math.sin(t * 10)) * 0.06 : 0);
    },
  };
}

// ------------------------------------------------------------------ bots

/** Each HQ hires its own look: the monkeys, gremlins and drones are recoloured per venue. */
export interface BotPalette {
  /** body, head, trim (ears and arms) */
  coder: [number, number, number];
  /** skin, horns, feet */
  tester: [number, number, number];
  /** body, rotors */
  drone: [number, number];
  /** the trim glows, for the neon HQ */
  neon?: boolean;
}

export const BOT_PALETTES: BotPalette[] = [
  // garage: cardboard, duct tape and whatever was in the shed
  {
    coder: [0xe8590c, 0xffa94d, 0xc2410c],
    tester: [0x94d82d, 0xffe066, 0x5c940d],
    drone: [0x868e96, 0xdee2e6],
  },
  // C-grade office: beige, like everything else there
  {
    coder: [0xa89f84, 0xcfc6ad, 0x7a7160],
    tester: [0x74c0fc, 0xd0ebff, 0x1c7ed6],
    drone: [0x495057, 0xadb5bd],
  },
  // B-grade loft: the classic teal, orange and pink
  {
    coder: [0x20c997, 0x63e6be, 0x12b886],
    tester: [0xffa94d, 0xfff3bf, 0xf76707],
    drone: [0xf06595, 0xdee2e6],
  },
  // A-grade campus: white, glossy, unreasonably expensive
  {
    coder: [0xf1f3f5, 0xffffff, 0x4dabf7],
    tester: [0xcc5de8, 0xf3d9fa, 0x862e9c],
    drone: [0xffffff, 0x4dabf7],
  },
  // Vibe Tower: black with cyan light lines
  {
    coder: [0x1b1b2f, 0x2b2f4a, 0x4dd8ff],
    tester: [0x0b7285, 0x4dd8ff, 0x4dd8ff],
    drone: [0x1b1b2f, 0x4dd8ff],
    neon: true,
  },
];

const trim = (p: BotPalette, c: number) => (p.neon ? glow(c, 1.2) : mat(c));

export function coderBot(p: BotPalette = BOT_PALETTES[2]): Prop {
  // monkeys and gremlins stay at their posts, so they are in your way; drones fly over your head
  const g = solid(new THREE.Group(), { round: true });
  const body = new THREE.Group();
  body.add(box(0.55, 0.55, 0.42, mat(p.coder[0]), 0, 0.5, 0));
  body.add(box(0.66, 0.46, 0.5, mat(p.coder[1]), 0, 1.02, 0));
  body.add(eye(0.11, -0.16, 1.05, 0.25), eye(0.11, 0.16, 1.05, 0.25));
  body.add(box(0.22, 0.04, 0.03, mat(DARK), 0, 0.9, 0.26));
  body.add(
    cyl(0.02, 0.02, 0.26, mat(DARK), 0, 1.38, 0, 5),
    ball(0.07, glow(0xffd43b, 1.5), 0, 1.54, 0, 1),
  );
  // monkey ears, because it is a code monkey
  body.add(
    ball(0.13, trim(p, p.coder[2]), -0.38, 1.05, 0, 1),
    ball(0.13, trim(p, p.coder[2]), 0.38, 1.05, 0, 1),
  );
  const arms = [
    box(0.12, 0.12, 0.42, trim(p, p.coder[2]), -0.36, 0.55, 0.22),
    box(0.12, 0.12, 0.42, trim(p, p.coder[2]), 0.36, 0.55, 0.22),
  ];
  body.add(...arms);
  g.add(body);
  // the laptop sits right under its nose, keyboard nearest the monkey, lid at the far edge
  g.add(box(0.5, 0.06, 0.34, mat(0x495057), 0, 0.31, 0.4)); // laptop base
  g.add(box(0.4, 0.01, 0.2, mat(0x1b1b2f), 0, 0.345, 0.37)); // keys
  const lid = box(0.5, 0.32, 0.04, mat(0x343a55), 0, 0.47, 0.56);
  lid.rotation.x = 0.25;
  g.add(lid);
  // a tiny version of the main screen: the same chat, scrolling at its own pace
  const chat = chatTexture(0.08);
  // the screen is on the monkey's side of the lid, like an actual laptop; the monkeys face the
  // wall, so from the room you look over their shoulders at it
  const tiny = new THREE.Mesh(
    new THREE.PlaneGeometry(0.44, 0.26),
    new THREE.MeshBasicMaterial({ map: chat }),
  );
  tiny.position.set(0, 0.47, 0.538);
  tiny.rotation.x = 0.25;
  tiny.rotateY(Math.PI);
  g.add(tiny);
  fuse(g, [body, ...arms]);
  const seed = Math.random() * 10;
  return {
    group: g,
    update(dt, t, activity) {
      const s = t * (6 + activity * 14) + seed;
      chat.offset.y -= dt * activity * 0.12;
      body.position.y = Math.abs(Math.sin(s * 0.5)) * 0.06;
      arms[0].position.y = 0.55 + Math.sin(s * 2) * 0.07;
      arms[1].position.y = 0.55 + Math.cos(s * 2) * 0.07;
      body.rotation.z = Math.sin(s * 0.25) * 0.05;
    },
  };
}

export function testerBot(p: BotPalette = BOT_PALETTES[2]): Prop {
  const g = solid(new THREE.Group(), { round: true, pad: -0.1 });
  const body = new THREE.Group();
  body.add(ball(0.42, mat(p.tester[0]), 0, 0.5, 0, 1));
  body.add(eye(0.2, 0, 0.62, 0.3)); // cyclops gremlin
  for (const s of [-1, 1]) {
    const horn = cone(0.09, 0.3, trim(p, p.tester[1]), s * 0.25, 0.95, 0, 6);
    horn.rotation.z = -s * 0.5;
    body.add(horn);
    body.add(box(0.14, 0.1, 0.2, mat(p.tester[2]), s * 0.2, 0.06, 0.05)); // feet
  }
  body.add(box(0.3, 0.05, 0.04, mat(DARK), 0, 0.33, 0.37));
  // magnifying glass
  const glass = new THREE.Group();
  const ring = torus(0.17, 0.035, mat(DARK), 0, 0.2, 0);
  glass.add(ring, cyl(0.03, 0.03, 0.26, mat(DARK), 0, -0.05, 0, 5));
  glass.position.set(0.48, 0.5, 0.2);
  body.add(glass);
  g.add(body);
  fuse(g, [body, glass]);
  const seed = Math.random() * 10;
  return {
    group: g,
    update(_dt, t, activity) {
      const s = t * (4 + activity * 10) + seed;
      body.position.y = Math.abs(Math.sin(s)) * (0.08 + activity * 0.12);
      body.rotation.y = Math.sin(s * 0.4) * 0.5;
      glass.rotation.z = Math.sin(s * 1.3) * 0.5;
    },
  };
}

export function droneBot(p: BotPalette = BOT_PALETTES[2]): Prop {
  const g = new THREE.Group();
  const body = ball(0.36, mat(p.drone[0]), 0, 0, 0, 1);
  body.scale.y = 0.65;
  g.add(body, eye(0.1, -0.14, 0.02, 0.28), eye(0.1, 0.14, 0.02, 0.28));
  const props: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    g.add(cyl(0.02, 0.02, 0.2, mat(DARK), s * 0.3, 0.27, 0, 5));
    const rotor = box(0.5, 0.02, 0.07, trim(p, p.drone[1]), s * 0.3, 0.38, 0);
    rotor.castShadow = false;
    g.add(rotor);
    props.push(rotor);
  }
  const pkg = box(0.24, 0.2, 0.24, mat(WOOD), 0, -0.42, 0);
  g.add(pkg, cyl(0.01, 0.01, 0.2, mat(DARK), 0, -0.25, 0, 4));
  fuse(g, [...props, pkg]);
  return {
    group: g,
    update(dt, t, activity) {
      for (const p of props) p.rotation.y += dt * (25 + activity * 30);
      pkg.visible = activity > 0.02 ? Math.sin(t * 3 + g.position.x) > -0.3 : true;
    },
  };
}

/** A party hat, for parades. Sits on top of whatever it is given, slightly askew. */
export function partyHat(color: number): THREE.Group {
  const g = new THREE.Group();
  const h = cone(0.13, 0.34, mat(color), 0, 0.17, 0, 8);
  g.add(h, ball(0.04, mat(0xffffff), 0, 0.36, 0, 1));
  g.rotation.z = -0.35;
  return g;
}

export interface RackProp extends Prop {
  setCool(on: boolean): void;
}

export function gpuRack(): RackProp {
  const g = solid(new THREE.Group());
  g.add(box(1.3, 2.6, 0.9, mat(0x2b2f4a), 0, 1.3, 0));
  const leds: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 5; i++) {
    const m = glow([0x69db7c, 0x4dd8ff, 0xffd43b, 0xff8fab, 0x69db7c][i], 1);
    leds.push(m);
    const strip = box(1.0, 0.12, 0.05, m, 0, 0.5 + i * 0.42, 0.46);
    strip.castShadow = false;
    g.add(strip);
  }
  const seed = Math.random() * 20;
  let cool = false;
  return {
    group: g,
    setCool(on) {
      if (on === cool) return;
      cool = on;
      for (const m of leds) {
        m.color.setHex(0x69db7c);
        m.emissive.setHex(0x8ce99a);
      }
    },
    update(_dt, t) {
      leds.forEach(
        (m, i) =>
          (m.emissiveIntensity = 0.4 + (Math.sin(t * (5 + i * 1.7) + seed + i) > 0 ? 1.4 : 0)),
      );
    },
  };
}

// ------------------------------------------------------------------ wandering investor

export function investor(): Prop {
  const g = new THREE.Group();
  const body = new THREE.Group();
  const bag = ball(0.62, mat(0x40c057), 0, 0.75, 0, 1);
  bag.scale.y = 0.95;
  body.add(bag, cyl(0.2, 0.3, 0.25, mat(0x2f9e44), 0, 1.38, 0, 8));
  body.add(
    cyl(0.34, 0.34, 0.5, mat(DARK), 0, 1.9, 0, 10),
    cyl(0.5, 0.5, 0.06, mat(DARK), 0, 1.65, 0, 10),
  ); // top hat
  body.add(eye(0.12, -0.2, 0.95, 0.5), eye(0.12, 0.2, 0.95, 0.5));
  const monocle = torus(0.16, 0.025, mat(0xffd43b, { metalness: 0.8 }), 0.2, 0.95, 0.6);
  body.add(monocle);
  const dollar: Label = label('$', '#ffd43b', '#1b1b2f', 0.75);
  dollar.sprite.position.set(0, 0.62, 0.7);
  dollar.sprite.material.depthTest = true;
  body.add(dollar.sprite);
  for (const s of [-1, 1]) body.add(box(0.18, 0.2, 0.3, mat(DARK), s * 0.25, 0.1, 0.05));
  g.add(body);
  const beam = cyl(
    0.8,
    0.8,
    14,
    new THREE.MeshBasicMaterial({
      color: 0xffec99,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
    0,
    7,
    0,
    12,
  );
  beam.castShadow = false;
  beam.receiveShadow = false;
  g.add(beam);
  const tag = label('FREE MONEY', '#69db7c', '#1b1b2f', 0.7);
  tag.sprite.position.set(0, 3.1, 0);
  g.add(tag.sprite);
  return {
    group: g,
    update(_dt, t) {
      body.position.y = Math.abs(Math.sin(t * 4)) * 0.35;
      body.rotation.y = Math.sin(t * 1.5) * 0.6;
      beam.scale.x = beam.scale.z = 1 + Math.sin(t * 6) * 0.15;
    },
  };
}

// ------------------------------------------------------------------ incident fire

export function fire(): Prop {
  const g = new THREE.Group();
  const flames: THREE.Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const f = cone(
      0.25 + Math.random() * 0.2,
      0.9 + Math.random() * 0.7,
      glow(i % 2 ? 0xffa94d : 0xff4d6d, 2.2),
      -1.2 + i * 0.4,
      1.6,
      0.4 + Math.random() * 0.4,
      6,
    );
    f.castShadow = false;
    g.add(f);
    flames.push(f);
  }
  const bang = label('!', '#ff4d6d', '#ffffff', 1.3);
  bang.sprite.position.set(0, 5.2, 0);
  g.add(bang.sprite);
  return {
    group: g,
    update(_dt, t) {
      flames.forEach((f, i) => {
        f.scale.y = 0.7 + Math.abs(Math.sin(t * (9 + i) + i)) * 0.8;
        f.position.y = 1.2 + f.scale.y * 0.4;
      });
      bang.sprite.position.y = 5.2 + Math.abs(Math.sin(t * 6)) * 0.4;
    },
  };
}

// ------------------------------------------------------------------ scenery

/** Office clutter along the edges, purely for charm. */
export function clutter(): THREE.Group {
  const g = new THREE.Group();
  // pizza box tower
  const pizza = solid(new THREE.Group());
  g.add(pizza);
  for (let i = 0; i < 6; i++) {
    const p = box(
      1.1,
      0.12,
      1.1,
      mat(i % 2 ? 0xf1e4c9 : 0xe9d8a6),
      14.2 + Math.sin(i * 2) * 0.08,
      0.06 + i * 0.12,
      6.2,
    );
    p.rotation.y = i * 0.3;
    pizza.add(p);
  }
  // whiteboard with The Plan
  const wb = new THREE.Group();
  wb.add(
    box(3.4, 2.0, 0.12, mat(0xffffff), 0, 2.1, 0),
    box(3.6, 0.12, 0.2, mat(0x868e96), 0, 1.05, 0.05),
  );
  wb.add(
    box(0.1, 1.1, 0.1, mat(0x868e96), -1.5, 0.55, 0),
    box(0.1, 1.1, 0.1, mat(0x868e96), 1.5, 0.55, 0),
  );
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 150;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 256, 150);
  ctx.font = 'bold 22px "Comic Sans MS", "Chalkboard SE", cursive, sans-serif';
  ctx.fillStyle = '#e03131';
  ctx.fillText('THE PLAN', 70, 28);
  ctx.fillStyle = '#1b1b2f';
  ctx.font = 'bold 19px "Comic Sans MS", "Chalkboard SE", cursive, sans-serif';
  ['1. prompt', '2. paste the errors back', '3. ship', '4. ???', '5. log off forever'].forEach(
    (s, i) => ctx.fillText(s, 22, 56 + i * 22),
  );
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const plan = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 1.85),
    new THREE.MeshBasicMaterial({ map: t }),
  );
  plan.position.set(0, 2.1, 0.07);
  wb.add(plan);
  wb.position.set(-13.5, 0, -9.5);
  wb.rotation.y = 0.5;
  g.add(solid(wb));
  return g;
}

export function cloud(): THREE.Group {
  const g = new THREE.Group();
  // unlit: a cloud is lit by the sky, not by whatever bulbs happen to be on inside the office
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
  const puffs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const puff = new THREE.IcosahedronGeometry(1.6 + Math.random() * 1.2, 1);
    puff.scale(1, 0.6, 1);
    puff.translate(i * 1.9 - 3, Math.random() * 0.8, Math.random() * 1.5);
    puffs.push(puff);
  }
  // four puffs, one mesh: there are eighteen clouds up there
  g.add(new THREE.Mesh(mergeGeometries(puffs), m));
  for (const p of puffs) p.dispose();
  g.userData['mat'] = m;
  return g;
}

// ------------------------------------------------------------------ silly side things

export interface CoffeeProp extends Prop {
  setReady(ready: boolean): void;
}

export function coffeeMachine(): CoffeeProp {
  const g = solid(new THREE.Group());
  g.add(box(1.5, 1.0, 1.0, mat(0x868e96), 0, 0.5, 0)); // counter
  g.add(box(0.9, 1.1, 0.7, mat(0xe03131), 0, 1.55, -0.1));
  g.add(box(0.5, 0.12, 0.5, mat(DARK), 0, 1.06, 0.3)); // drip tray
  g.add(cyl(0.05, 0.05, 0.2, mat(DARK), 0, 1.6, 0.3, 6)); // spout
  const light = glow(0x69db7c, 1.5);
  g.add(ball(0.08, light, 0.3, 1.9, 0.26, 1));
  const cup = new THREE.Group();
  cup.add(
    cyl(0.16, 0.12, 0.28, mat(0xffffff), 0, 0, 0, 10),
    cyl(0.13, 0.13, 0.02, mat(0x5c3d2e), 0, 0.14, 0, 10),
  );
  const steam = [0, 1, 2].map((i) => {
    const puff = ball(
      0.07,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }),
      (i - 1) * 0.07,
      0.3,
      0,
      0,
    );
    puff.castShadow = false;
    cup.add(puff);
    return puff;
  });
  cup.position.set(0, 1.26, 0.3);
  g.add(cup);
  const sign = label('COFFEE', '#ffd8a8', '#1b1b2f', 0.8);
  sign.sprite.position.set(0, 3.0, 0);
  g.add(sign.sprite);
  let ready = true;
  return {
    group: g,
    setReady(r) {
      ready = r;
      cup.visible = r;
      light.color.setHex(r ? 0x69db7c : 0xffa94d);
      light.emissive.setHex(r ? 0x69db7c : 0xffa94d);
      sign.set(r ? 'COFFEE' : 'BREWING', r ? '#ffd8a8' : '#ced4da');
    },
    update(_dt, t) {
      steam.forEach((p, i) => {
        const k = (t * 0.6 + i / 3) % 1;
        p.position.y = 0.2 + k * 0.5;
        p.scale.setScalar(0.6 + k);
        (p.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k);
      });
      light.emissiveIntensity = ready ? 1.5 : 0.6 + Math.sin(t * 8) * 0.5;
    },
  };
}

/** The office cat. It rides a robot vacuum. It does not help. */
export function roombaCat(): Prop {
  const g = new THREE.Group();
  g.add(cyl(0.6, 0.6, 0.16, mat(0x343a55), 0, 0.1, 0, 14));
  g.add(ball(0.05, glow(0x69db7c, 2), 0, 0.2, 0.45, 0));
  const cat = new THREE.Group();
  const fur = sssFx(mat(0xffa94d), 0xff8a3c);
  const body = ball(0.3, fur, 0, 0.42, -0.05, 1);
  body.scale.set(1, 0.85, 1.25);
  cat.add(body, ball(0.22, fur, 0, 0.72, 0.25, 1));
  for (const s of [-1, 1]) {
    cat.add(cone(0.08, 0.16, fur, s * 0.12, 0.95, 0.25, 4));
    cat.add(ball(0.035, mat(DARK), s * 0.08, 0.75, 0.45, 0));
  }
  cat.add(ball(0.03, mat(0xff8fab), 0, 0.69, 0.47, 0));
  const tail = cyl(0.04, 0.04, 0.5, fur, 0, 0.6, -0.4, 5);
  cat.add(tail);
  g.add(cat);
  return {
    group: g,
    update(_dt, t, activity) {
      tail.rotation.x = -0.6 + Math.sin(t * 3) * 0.3;
      tail.rotation.z = Math.sin(t * 2.2) * 0.4;
      // a boop makes the cat hop
      cat.position.y = activity * 0.5;
      cat.rotation.y = activity * Math.PI * 2;
    },
  };
}
