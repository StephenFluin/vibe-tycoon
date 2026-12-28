import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * The fancy rendering, one switch each, cheapest first. The first seven cost next to nothing;
 * ambient occlusion, volumetric light, motion blur and the grade each add a screen pass, and
 * planar reflection draws the whole scene a second time (about as much as the rest together).
 */
export const GFX_OPTIONS = [
  { id: 'noise', name: 'Procedural noise', hint: 'grain in floors and walls' },
  { id: 'normals', name: 'Normal maps', hint: 'bumps that catch the light' },
  { id: 'roughness', name: 'Roughness maps', hint: 'worn and polished patches' },
  { id: 'sky', name: 'HDRI sky', hint: 'a lit sky that lights the room' },
  { id: 'softShadows', name: 'Soft shadows', hint: 'blurred shadow edges' },
  { id: 'sss', name: 'Subsurface scattering', hint: 'light glows through skin and leaves' },
  { id: 'particles', name: 'Particles', hint: 'dust drifting in the light' },
  { id: 'ao', name: 'Ambient occlusion', hint: 'shade in corners and under things' },
  { id: 'reflections', name: 'Planar reflection', hint: 'the floor mirrors the room' },
  { id: 'volumetric', name: 'Volumetric light', hint: 'sun rays and lamp shafts' },
  { id: 'motionBlur', name: 'Motion blur', hint: 'smears when you turn fast' },
  { id: 'grade', name: 'Colour grade', hint: 'contrast, warmth and a vignette' },
] as const;

export type GfxId = (typeof GFX_OPTIONS)[number]['id'];
export type Gfx = Record<GfxId, boolean>;

/**
 * What gets switched off, in this order, when the frame rate cannot keep up: the second scene
 * render first, then the screen passes from dearest to cheapest. Phones start with all of these
 * off, which also keeps them on the plain render path (no off-screen targets at all).
 */
export const GFX_HEAVY: GfxId[] = ['reflections', 'ao', 'volumetric', 'motionBlur', 'grade'];
const HEAVY = GFX_HEAVY;

export function gfxDefaults(mobile: boolean): Gfx {
  const g = {} as Gfx;
  for (const o of GFX_OPTIONS) g[o.id] = !(mobile && HEAVY.includes(o.id));
  return g;
}

/** What the game looked like before any of this: only the soft shadows it always had. */
export function gfxOff(): Gfx {
  const g = {} as Gfx;
  for (const o of GFX_OPTIONS) g[o.id] = o.id === 'softShadows';
  return g;
}

// ------------------------------------------------------------------ what is switched on

/** the settings in force; materials built later (a new venue) read them as they register */
let current: Gfx = gfxOff();
const surfaces = new Set<THREE.MeshStandardMaterial>();
const skins = new Set<THREE.MeshStandardMaterial>();
const shafts = new Set<THREE.Object3D>();

// ------------------------------------------------------------------ procedural noise

const NOISE_SIZE = 256;
let noiseTextures: { detail: THREE.DataTexture; normal: THREE.DataTexture } | null = null;

/**
 * Tileable fractal noise, made once at startup. `detail` holds the height in red (it grains the
 * colour) and a roughness in green; `normal` is the same height field turned into a normal map.
 */
function noise() {
  if (noiseTextures) return noiseTextures;
  const S = NOISE_SIZE;
  let seed = 1337;
  const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const fbm = (base: number, octaves: number) => {
    const out = new Float32Array(S * S);
    let amp = 0.5;
    for (let o = 0, cells = base; o < octaves; o++, cells *= 2, amp *= 0.5) {
      const grid = new Float32Array(cells * cells);
      for (let i = 0; i < grid.length; i++) grid[i] = rand();
      for (let y = 0; y < S; y++) {
        const fy = (y / S) * cells;
        const y0 = Math.floor(fy);
        const ty = fy - y0;
        const sy = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < S; x++) {
          const fx = (x / S) * cells;
          const x0 = Math.floor(fx);
          const tx = fx - x0;
          const sx = tx * tx * (3 - 2 * tx);
          // the lattice wraps, so the texture tiles without a seam
          const x1 = (x0 + 1) % cells;
          const y1 = (y0 + 1) % cells;
          const a = grid[y0 * cells + x0];
          const b = grid[y0 * cells + x1];
          const c = grid[y1 * cells + x0];
          const d = grid[y1 * cells + x1];
          out[y * S + x] += amp * (a + (b - a) * sx + (c + (d - c) * sx - (a + (b - a) * sx)) * sy);
        }
      }
    }
    return out;
  };
  const height = fbm(6, 5);
  const patches = fbm(3, 4);
  const detail = new Uint8Array(S * S * 4);
  const normal = new Uint8Array(S * S * 4);
  const at = (x: number, y: number) => height[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const h = height[y * S + x];
      detail[i] = Math.round(h * 255);
      // mostly matte, with smoother patches where the low-frequency noise runs high
      const worn = Math.min(1, Math.max(0, (patches[y * S + x] - 0.42) * 3.2));
      detail[i + 1] = Math.round((1 - worn * 0.5 - (h - 0.5) * 0.25) * 255);
      detail[i + 2] = 0;
      detail[i + 3] = 255;
      const dx = (at(x + 1, y) - at(x - 1, y)) * 5;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 5;
      const len = Math.hypot(dx, dy, 1);
      normal[i] = Math.round((-dx / len) * 127.5 + 127.5);
      normal[i + 1] = Math.round((-dy / len) * 127.5 + 127.5);
      normal[i + 2] = Math.round((1 / len) * 127.5 + 127.5);
      normal[i + 3] = 255;
    }
  }
  const make = (data: Uint8Array) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  return (noiseTextures = { detail: make(detail), normal: make(normal) });
}

/** A copy of a noise texture with its own tiling (the pixels are shared). */
function tiled(tex: THREE.Texture, rx: number, ry: number) {
  const t = tex.clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------ surfaces: noise, normals, roughness

interface SurfaceData {
  normal: THREE.Texture;
  rough: THREE.Texture;
  grain: { value: number };
}

/**
 * A floor, wall or slab of ground: it gets grain in its colour, a normal map and a roughness
 * map, each from the same noise and each only while its setting is on. `tiles` is how many
 * times the noise repeats across the surface (default: twice per repeat of its own texture).
 */
export function surfaceFx<T extends THREE.MeshStandardMaterial>(m: T, tiles?: number): T {
  const n = noise();
  const rx = tiles ?? (m.map ? m.map.repeat.x * 2 : 2);
  const ry = tiles ?? (m.map ? m.map.repeat.y * 2 : 2);
  const data: SurfaceData = {
    normal: tiled(n.normal, rx, ry),
    rough: tiled(n.detail, rx, ry),
    grain: { value: 0 },
  };
  m.userData['fx'] = data;
  m.normalScale.set(0.55, 0.55);
  m.onBeforeCompile = (shader) => {
    shader.uniforms['vtGrainTex'] = { value: n.detail };
    shader.uniforms['vtGrain'] = data.grain;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D vtGrainTex;\nuniform float vtGrain;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        #if defined( VT_GRAIN ) && defined( USE_MAP )
          diffuseColor.rgb *= 1.0 + vtGrain * ( texture2D( vtGrainTex, vMapUv * 1.7 ).r - 0.5 );
        #endif`,
      );
  };
  m.customProgramCacheKey = () => 'vt-surface';
  surfaces.add(m);
  m.addEventListener('dispose', () => {
    surfaces.delete(m);
    data.normal.dispose();
    data.rough.dispose();
  });
  applySurface(m);
  return m;
}

function applySurface(m: THREE.MeshStandardMaterial) {
  const data = m.userData['fx'] as SurfaceData;
  m.normalMap = current.normals ? data.normal : null;
  m.roughnessMap = current.roughness ? data.rough : null;
  data.grain.value = current.noise ? 0.34 : 0;
  if (current.noise) m.defines = { ...m.defines, VT_GRAIN: '' };
  else if (m.defines) delete m.defines['VT_GRAIN'];
  m.needsUpdate = true;
}

// ------------------------------------------------------------------ subsurface scattering

/**
 * Skin, leaves and rubber: light wraps a little past the shadow line and glows through thin
 * edges when something bright is behind them. The cheap kind: no blur, no extra pass.
 */
export function sssFx<T extends THREE.MeshStandardMaterial>(m: T, tint = 0xff5a3c): T {
  const color = new THREE.Color(tint);
  m.onBeforeCompile = (shader) => {
    shader.uniforms['vtSssTint'] = { value: color };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 vtSssTint;
        float vtSss( vec3 L, vec3 N, vec3 V ) {
          float lit = dot( N, L );
          float wrap = max( 0.0, ( lit + 0.6 ) / 1.6 ) - max( 0.0, lit );
          float back = pow( clamp( dot( V, - normalize( L + N * 0.35 ) ), 0.0, 1.0 ), 3.0 );
          return wrap * 1.1 + back * 0.9;
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#ifdef VT_SSS
        {
          IncidentLight vtLight;
          vec3 vtSum = vec3( 0.0 );
          #if NUM_DIR_LIGHTS > 0
          for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
            getDirectionalLightInfo( directionalLights[ i ], vtLight );
            vtSum += vtLight.color * vtSss( vtLight.direction, geometryNormal, geometryViewDir );
          }
          #endif
          #if NUM_POINT_LIGHTS > 0
          for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
            getPointLightInfo( pointLights[ i ], geometryPosition, vtLight );
            vtSum += vtLight.color * vtSss( vtLight.direction, geometryNormal, geometryViewDir );
          }
          #endif
          reflectedLight.directDiffuse += vtSum * vtSssTint * diffuseColor.rgb * RECIPROCAL_PI;
        }
        #endif
        #include <lights_fragment_end>`,
      );
  };
  m.customProgramCacheKey = () => 'vt-sss';
  skins.add(m);
  m.addEventListener('dispose', () => skins.delete(m));
  applySkin(m);
  return m;
}

function applySkin(m: THREE.MeshStandardMaterial) {
  if (current.sss) m.defines = { ...m.defines, VT_SSS: '' };
  else if (m.defines) delete m.defines['VT_SSS'];
  m.needsUpdate = true;
}

// ------------------------------------------------------------------ volumetric light: lamp shafts

const SHAFT_VERT = /* glsl */ `
  varying vec3 vNormalV;
  varying vec3 vViewV;
  varying float vUp;
  void main() {
    vec4 mv = modelViewMatrix * vec4( position, 1.0 );
    vNormalV = normalize( normalMatrix * normal );
    vViewV = normalize( - mv.xyz );
    vUp = uv.y;
    gl_Position = projectionMatrix * mv;
  }`;
const SHAFT_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uPower;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  varying float vUp;
  void main() {
    // thick through the middle of the cone, nothing at its silhouette
    float body = pow( abs( dot( normalize( vNormalV ), normalize( vViewV ) ) ), 2.2 );
    float fall = smoothstep( 0.0, 0.85, vUp ) * smoothstep( 1.0, 0.92, vUp );
    gl_FragColor = vec4( uColor * body * fall * fall * uPower, 1.0 );
  }`;

/** A cone of lit dust hanging under a lamp. It follows the lamp's brightness (a flickering tube). */
export function lightShaft(light: THREE.PointLight, height: number): THREE.Mesh {
  const h = Math.max(1, height);
  const geo = new THREE.CylinderGeometry(0.12, h * 0.42, h, 20, 1, true);
  geo.translate(0, -h / 2, 0);
  const base = light.intensity || 1;
  const uniforms = { uColor: { value: light.color }, uPower: { value: 0.1 } };
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: SHAFT_VERT,
      fragmentShader: SHAFT_FRAG,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.onBeforeRender = () => (uniforms.uPower.value = 0.1 * Math.min(1.5, light.intensity / base));
  mesh.visible = current.volumetric;
  mesh.renderOrder = 2;
  shafts.add(mesh);
  mesh.material.addEventListener('dispose', () => shafts.delete(mesh));
  light.add(mesh);
  return mesh;
}

// ------------------------------------------------------------------ shaders for the screen passes

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }`;

const COPY_FRAG = /* glsl */ `
  uniform sampler2D tColor;
  uniform vec3 uTint;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4( texture2D( tColor, vUv ).rgb * uTint, 1.0 );
  }`;

/** Camera motion blur: where was this pixel last frame, and smear along the way there. */
const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform mat4 uClipToWorld;
  uniform mat4 uPrevWorldToClip;
  uniform float uShutter;
  varying vec2 vUv;
  void main() {
    float depth = texture2D( tDepth, vUv ).x;
    vec4 clip = vec4( vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0 );
    vec4 world = uClipToWorld * clip;
    vec4 before = uPrevWorldToClip * ( world / world.w );
    vec2 velocity = ( clip.xy - before.xy / max( before.w, 0.0001 ) ) * 0.5 * uShutter;
    float speed = length( velocity );
    velocity *= min( speed, 0.035 ) / max( speed, 0.00001 );
    vec3 sum = vec3( 0.0 );
    for ( int i = 0; i < 6; i ++ ) {
      sum += texture2D( tColor, vUv - velocity * ( float( i ) / 5.0 - 0.5 ) ).rgb;
    }
    gl_FragColor = vec4( sum / 6.0, 1.0 );
  }`;

/** Sun rays: march from each pixel toward the sun, counting how much open sky is on the way. */
const RAYS_FRAG = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 uSun;
  uniform float uAspect;
  varying vec2 vUv;
  const int STEPS = 18;
  void main() {
    vec2 stride = ( uSun - vUv ) / float( STEPS ) * 0.92;
    // start each ray at a slightly different point so the steps do not show as rings
    float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    vec2 p = vUv + stride * jitter;
    float light = 0.0;
    float weight = 1.0;
    for ( int i = 0; i < STEPS; i ++ ) {
      float sky = step( 0.99999, texture2D( tDepth, p ).x );
      float near = length( ( p - uSun ) * vec2( uAspect, 1.0 ) );
      light += sky * smoothstep( 0.42, 0.0, near ) * weight;
      weight *= 0.95;
      p += stride;
    }
    gl_FragColor = vec4( vec3( light / float( STEPS ) ), 1.0 );
  }`;

/** The last pass: the grade (if it is on), then out to the screen's colour space. */
const FINAL_FRAG = /* glsl */ `
  uniform sampler2D tColor;
  uniform float uGrade;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D( tColor, vUv ).rgb;
    if ( uGrade > 0.5 ) {
      // a little more contrast around mid grey, richer colour, cool shadows under warm lights
      c = pow( max( c, 0.0 ) / 0.18, vec3( 1.06 ) ) * 0.18 * 0.96;
      float luma = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
      c = mix( vec3( luma ), c, 1.1 );
      float warm = smoothstep( 0.0, 0.6, luma );
      c *= mix( vec3( 0.97, 0.99, 1.04 ), vec3( 1.03, 1.0, 0.96 ), warm );
      // highlights roll off instead of clipping flat
      c = mix( c, 1.0 - exp( - c * 1.9 ) * 0.9, smoothstep( 0.55, 1.2, luma ) );
      vec2 q = vUv - 0.5;
      c *= 1.0 - dot( q, q ) * 0.4;
    }
    gl_FragColor = vec4( max( c, 0.0 ), 1.0 );
    #include <colorspace_fragment>
    // a pinch of noise so smooth gradients (the sky, the vignette) do not band
    float grain = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    gl_FragColor.rgb += ( grain - 0.5 ) / 255.0;
  }`;

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1.0 );
    // pinned to the far plane, wherever the camera goes
    gl_Position = p.xyww;
  }`;
const SKY_FRAG = /* glsl */ `
  uniform vec3 uSky;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uDisc;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize( vDir );
    float up = d.y;
    vec3 zenith = uSky * vec3( 0.62, 0.72, 0.95 );
    vec3 horizon = mix( uSky, vec3( 1.0 ), 0.42 );
    vec3 c = mix( horizon, zenith, pow( clamp( up, 0.0, 1.0 ), 0.55 ) );
    c = mix( c, uGround, smoothstep( 0.0, -0.08, up ) );
    float toSun = max( dot( d, uSunDir ), 0.0 );
    // a wide glow, a tight corona and a disc far brighter than white: this is what makes it "HDR"
    c += uSunColor * ( pow( toSun, 6.0 ) * 0.18 + pow( toSun, 90.0 ) * 0.9 + pow( toSun, 1800.0 ) * 30.0 * uDisc ) * step( -0.05, up );
    gl_FragColor = vec4( c, 1.0 );
  }`;

const MIRROR_VERT = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vMirror;
  varying vec3 vWorld;
  void main() {
    vMirror = textureMatrix * vec4( position, 1.0 );
    vWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  }`;
const MIRROR_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tNoise;
  uniform float uPolish;
  varying vec4 vMirror;
  varying vec3 vWorld;
  void main() {
    vec3 view = normalize( cameraPosition - vWorld );
    // glancing views reflect most; straight down you mostly see the floor itself
    float fresnel = mix( 0.1, 0.8, pow( 1.0 - clamp( view.y, 0.0, 1.0 ), 2.5 ) );
    vec4 n = texture2D( tNoise, vWorld.xz * 0.045 );
    // polished where the roughness noise says so, with a faint ripple from the height
    float polish = mix( 0.45, 1.0, smoothstep( 0.55, 0.95, 1.0 - n.g + 0.35 ) );
    vec4 uvw = vMirror;
    uvw.xy += ( n.r - 0.5 ) * 0.012 * uvw.w;
    vec3 mirror = texture2DProj( tDiffuse, uvw ).rgb;
    // a bright reflection must not wash out a floor that is already nearly white
    mirror = min( mirror, vec3( 1.0 ) );
    gl_FragColor = vec4( mirror, fresnel * polish * 0.6 * uPolish );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const DUST_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  attribute vec4 seed;
  varying float vFade;
  void main() {
    vec3 p = position;
    float t = uTime * ( 0.05 + seed.x * 0.06 );
    p.x += sin( t * 1.3 + seed.y * 40.0 ) * 0.9 + sin( t * 0.4 + seed.z * 17.0 ) * 0.6;
    p.z += cos( t * 1.1 + seed.z * 40.0 ) * 0.9;
    p.y = mod( p.y + t * 0.5 + sin( t + seed.w * 30.0 ) * 0.3, 5.4 ) + 0.15;
    vec4 mv = modelViewMatrix * vec4( p, 1.0 );
    gl_Position = projectionMatrix * mv;
    // motes swell and fade near the lens instead of popping, and twinkle as they tumble
    vFade = smoothstep( 0.4, 1.8, - mv.z ) * smoothstep( 22.0, 9.0, - mv.z )
      * ( 0.55 + 0.45 * sin( uTime * ( 0.6 + seed.w ) + seed.x * 60.0 ) )
      * smoothstep( 0.15, 0.6, p.y ) * smoothstep( 5.55, 5.0, p.y );
    gl_PointSize = uScale * ( 0.02 + seed.w * 0.025 ) / max( 0.4, - mv.z );
  }`;
const DUST_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vFade;
  void main() {
    float d = length( gl_PointCoord - 0.5 );
    float a = smoothstep( 0.5, 0.05, d ) * vFade;
    gl_FragColor = vec4( uColor * a * 0.3, 1.0 );
  }`;

// ------------------------------------------------------------------ the renderer's side of it

const DUST = 420;
const ROOM = { x: 17.5, zBack: -11.8, zFront: 8.3 };

/** where the sun ball hangs in the sky: the dome's glow and the sun rays both come from here */
export const SUN_AT = new THREE.Vector3(-46, 34, -90);

/** what the sky needs to know about a venue's light */
export interface FxLight {
  sunColor: THREE.Color;
  /** real daylight comes in (big windows, a terrace): the sky lights the room more */
  daylight: boolean;
  /** how polished the floor is, 0 to 1: bare concrete barely mirrors, a lobby floor does */
  polish: number;
  /** colour of the ground outside, which the sky dome shows below the horizon */
  ground: number;
}

/**
 * The floor of the room as a mirror: the scene drawn again from under the floor, small, into
 * its own texture, which a see-through sheet just above the floor then shows. The same sums as
 * three's Reflector, but drawn when asked instead of in the middle of the main picture.
 */
class FloorMirror {
  readonly mesh: THREE.Mesh;
  private target = new THREE.WebGLRenderTarget(4, 4, { colorSpace: THREE.SRGBColorSpace });
  private eye = new THREE.PerspectiveCamera();
  private textureMatrix = new THREE.Matrix4();
  private at = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private plane = new THREE.Plane();
  private clip = new THREE.Vector4();
  private q = new THREE.Vector4();
  private v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private rot = new THREE.Matrix4();
  private clear = new THREE.Color();

  constructor(polish: { value: number }) {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM.x * 2, ROOM.zFront - ROOM.zBack),
      new THREE.ShaderMaterial({
        name: 'VibeMirror',
        uniforms: {
          tDiffuse: { value: this.target.texture },
          textureMatrix: { value: this.textureMatrix },
          tNoise: { value: noise().detail },
          uPolish: polish,
        },
        vertexShader: MIRROR_VERT,
        fragmentShader: MIRROR_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(0, 0.008, (ROOM.zFront + ROOM.zBack) / 2);
    this.mesh.renderOrder = -1;
    this.mesh.updateMatrixWorld();
  }

  /** Half the canvas each way, and never wider than 960: the floor blurs it anyway. */
  resize(w: number, h: number) {
    const scale = Math.min(0.5, 960 / w);
    this.target.setSize(Math.max(1, Math.ceil(w * scale)), Math.max(1, Math.ceil(h * scale)));
  }

  render(
    r: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sky: THREE.Color,
  ) {
    const [view, look, target, camAt] = this.v;
    this.at.setFromMatrixPosition(this.mesh.matrixWorld);
    camera.updateMatrixWorld();
    camAt.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(this.at, camAt);
    // under the floor looking up there is nothing to mirror
    if (view.dot(this.up) > 0) return;
    view.reflect(this.up).negate().add(this.at);
    this.rot.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(this.rot).add(camAt);
    target.subVectors(this.at, look).reflect(this.up).negate().add(this.at);
    const eye = this.eye;
    eye.position.copy(view);
    eye.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(this.up);
    eye.lookAt(target);
    eye.far = camera.far;
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    this.textureMatrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(eye.projectionMatrix)
      .multiply(eye.matrixWorldInverse)
      .multiply(this.mesh.matrixWorld);
    // tilt the near plane onto the floor, so nothing below it gets into the picture
    this.plane.setFromNormalAndCoplanarPoint(this.up, this.at).applyMatrix4(eye.matrixWorldInverse);
    const clip = this.clip.set(
      this.plane.normal.x,
      this.plane.normal.y,
      this.plane.normal.z,
      this.plane.constant,
    );
    const p = eye.projectionMatrix.elements;
    this.q.set(
      (Math.sign(clip.x) + p[8]) / p[0],
      (Math.sign(clip.y) + p[9]) / p[5],
      -1,
      (1 + p[10]) / p[14],
    );
    clip.multiplyScalar(2 / clip.dot(this.q));
    p[2] = clip.x;
    p[6] = clip.y;
    p[10] = clip.z + 1 - 0.003;
    p[14] = clip.w;

    this.mesh.visible = false;
    const before = r.getRenderTarget();
    const shadows = r.shadowMap.autoUpdate;
    // the shadows were worked out for the main view; they do not need doing twice
    r.shadowMap.autoUpdate = false;
    r.getClearColor(this.clear);
    r.setRenderTarget(this.target);
    r.setClearColor(sky, 1);
    r.clear();
    r.render(scene, eye);
    r.setClearColor(this.clear);
    r.shadowMap.autoUpdate = shadows;
    r.setRenderTarget(before);
    this.mesh.visible = true;
  }

  dispose() {
    this.target.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * Owns everything the settings switch on that is not a material: the sky dome and the light it
 * bakes for the room, the floor mirror, the dust, and the chain of screen passes. With nothing
 * that needs a screen pass switched on, `post` is false and the world renders exactly as before.
 */
export class Fx {
  private gfx: Gfx = gfxOff();
  private w = 1;
  private h = 1;
  private sceneTarget: THREE.WebGLRenderTarget | null = null;
  private ping: THREE.WebGLRenderTarget | null = null;
  private pong: THREE.WebGLRenderTarget | null = null;
  private rays: THREE.WebGLRenderTarget | null = null;
  private gtao: GTAOPass | null = null;
  private quad = new FullScreenQuad();
  private copyMat = pass(COPY_FRAG, { tColor: null, uTint: new THREE.Color(1, 1, 1) });
  private addMat = pass(COPY_FRAG, { tColor: null, uTint: new THREE.Color(1, 1, 1) });
  private blurMat = pass(BLUR_FRAG, {
    tColor: null,
    tDepth: null,
    uClipToWorld: new THREE.Matrix4(),
    uPrevWorldToClip: new THREE.Matrix4(),
    uShutter: 1,
  });
  private raysMat = pass(RAYS_FRAG, { tDepth: null, uSun: new THREE.Vector2(), uAspect: 1 });
  private finalMat = pass(FINAL_FRAG, { tColor: null, uGrade: 0 });
  private worldToClip = new THREE.Matrix4();
  private prevWorldToClip = new THREE.Matrix4();
  private hasPrev = false;
  private sunView = new THREE.Vector3();
  private sunScreen = new THREE.Vector3();
  /** which screen passes the current off-screen targets were built for */
  private targetsFor = '';

  private skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uSky: { value: new THREE.Color(0x8fd3ff) },
      uGround: { value: new THREE.Color(0x7bc96f) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(0xfff1d6) },
      uDisc: { value: 1 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  private dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.skyMat);
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private bakedSky = new THREE.Color(-1, -1, -1);
  private bakeIn = 0;
  private envDirty = true;
  private hemiBase = 1;

  private mirror: FloorMirror | null = null;
  private polish = { value: 0.6 };
  private daylight = true;
  private dust: THREE.Points;
  private dustUniforms = {
    uTime: { value: 0 },
    uScale: { value: 1000 },
    uColor: { value: new THREE.Color(0xfff2d8) },
  };

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private hemi: THREE.HemisphereLight,
    /** other scenes lit by the same sky (the hands, the body-cam) */
    private alsoLit: THREE.Scene[],
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.dome.visible = false;
    scene.add(this.dome);
    const envDome = new THREE.Mesh(this.dome.geometry, this.skyMat);
    envDome.scale.setScalar(50);
    this.envScene.add(envDome);

    this.addMat.blending = THREE.AdditiveBlending;
    this.addMat.transparent = true;

    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(DUST * 3);
    const seed = new Float32Array(DUST * 4);
    let s = 7;
    const rand = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < DUST; i++) {
      pos.set(
        [
          (rand() * 2 - 1) * (ROOM.x - 1),
          rand() * 5.4,
          ROOM.zBack + 1 + rand() * (ROOM.zFront - ROOM.zBack - 2),
        ],
        i * 3,
      );
      seed.set([rand(), rand(), rand(), rand()], i * 4);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.dust = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.dustUniforms,
        vertexShader: DUST_VERT,
        fragmentShader: DUST_FRAG,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.dust.frustumCulled = false;
    this.dust.visible = false;
    this.dust.renderOrder = 3;
    scene.add(this.dust);
  }

  /** true while the world has to be drawn off-screen first and finished by the screen passes */
  get post() {
    const g = this.gfx;
    return g.ao || g.motionBlur || g.volumetric || g.grade;
  }

  /** Switch things on and off. `scenes` are every scene whose materials may need rebuilding. */
  set(g: Gfx, scenes: THREE.Scene[]) {
    const was = this.gfx;
    this.gfx = current = { ...g };
    for (const m of surfaces) applySurface(m);
    for (const m of skins) applySkin(m);
    for (const s of shafts) s.visible = g.volumetric;
    this.dust.visible = g.particles;
    this.dome.visible = g.sky;
    this.envDirty = true;
    if (!g.sky) this.dropEnv();
    this.applyAmbient();

    if (g.softShadows !== was.softShadows) {
      this.renderer.shadowMap.type = g.softShadows ? THREE.VSMShadowMap : THREE.BasicShadowMap;
      this.renderer.shadowMap.needsUpdate = true;
      for (const scene of scenes) {
        scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) if (m) m.needsUpdate = true;
        });
      }
    }

    if (g.reflections && !this.mirror) {
      this.mirror = new FloorMirror(this.polish);
      this.mirror.resize(this.w, this.h);
      this.scene.add(this.mirror.mesh);
    }
    if (!g.reflections && this.mirror) {
      this.scene.remove(this.mirror.mesh);
      this.mirror.dispose();
      this.mirror = null;
    }
    if (!this.post) this.dropTargets();
    else if (this.targetsFor !== this.targetsKey()) this.buildTargets();
    this.hasPrev = false;
  }

  /** The venue changed its light: the sky follows, and so does what it bakes into the room. */
  setLight(l: FxLight, hemiIntensity: number) {
    const u = this.skyMat.uniforms;
    (u['uSunColor'].value as THREE.Color).copy(l.sunColor);
    (u['uGround'].value as THREE.Color).setHex(l.ground).multiplyScalar(0.8);
    u['uSunDir'].value.copy(SUN_AT).normalize();
    this.dustUniforms.uColor.value.copy(l.sunColor).lerp(new THREE.Color(0xffffff), 0.5);
    this.hemiBase = hemiIntensity;
    this.daylight = l.daylight;
    this.polish.value = l.polish;
    this.applyAmbient();
    this.envDirty = true;
  }

  /** The canvas changed size: so do the off-screen targets. */
  resize() {
    // a different pixel ratio changes whether the targets antialias: build them afresh
    if (this.sceneTarget && this.targetsFor !== this.targetsKey()) this.buildTargets();
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.w = Math.max(1, size.x);
    this.h = Math.max(1, size.y);
    this.dustUniforms.uScale.value = this.h;
    if (this.sceneTarget) {
      this.sceneTarget.setSize(this.w, this.h);
      this.ping?.setSize(this.w, this.h);
      this.pong?.setSize(this.w, this.h);
      this.rays?.setSize(Math.ceil(this.w / 4), Math.ceil(this.h / 4));
      this.gtao?.setSize(Math.ceil(this.w / 2), Math.ceil(this.h / 2));
    }
    this.mirror?.resize(this.w, this.h);
    this.hasPrev = false;
  }

  /**
   * Per frame, before the world is drawn: the dust drifts, the sky re-bakes if its colour has
   * moved on, and the floor mirror takes its picture. The mirror goes first on purpose: stopping
   * half way through the main picture to draw another one is what a phone's GPU is worst at.
   */
  update(dt: number, t: number, sky: THREE.Color) {
    this.dustUniforms.uTime.value = t;
    this.updateSky(dt, sky);
    this.mirror?.render(this.renderer, this.scene, this.camera, sky);
  }

  private updateSky(dt: number, sky: THREE.Color) {
    if (!this.gfx.sky) return;
    (this.skyMat.uniforms['uSky'].value as THREE.Color).copy(sky);
    this.camera.getWorldPosition(this.dome.position);
    this.dome.scale.setScalar(this.camera.far * 0.9);
    this.bakeIn -= dt;
    const moved =
      Math.abs(sky.r - this.bakedSky.r) +
      Math.abs(sky.g - this.bakedSky.g) +
      Math.abs(sky.b - this.bakedSky.b);
    if ((this.envDirty || moved > 0.03) && this.bakeIn <= 0) {
      this.envDirty = false;
      this.bakeIn = 0.4;
      this.bakedSky.copy(sky);
      const target = this.renderer.getRenderTarget();
      const old = this.env;
      // the baked light is the sky without its sun disc: the sun already has a lamp of its own
      this.skyMat.uniforms['uDisc'].value = 0;
      // in a headset every render is drawn once per eye, unless told this one is not for the eyes
      const xr = this.renderer.xr.enabled;
      this.renderer.xr.enabled = false;
      this.env = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
      this.renderer.xr.enabled = xr;
      this.skyMat.uniforms['uDisc'].value = 1;
      this.renderer.setRenderTarget(target);
      for (const s of [this.scene, ...this.alsoLit]) s.environment = this.env.texture;
      this.applyAmbient();
      old?.dispose();
    }
  }

  /**
   * Draws a frame through the screen passes. Call only while `post` is true. The hands are drawn
   * after the passes that read depth (so nothing blurs or shades them) but before the grade.
   */
  render(hands: THREE.Scene, handsCamera: THREE.Camera, sky: THREE.Color, dt: number) {
    const r = this.renderer;
    const g = this.gfx;
    const scene = this.sceneTarget!;
    r.setRenderTarget(scene);
    r.setClearColor(sky, 1);
    r.clear();
    r.render(this.scene, this.camera);

    let from: THREE.WebGLRenderTarget = scene;
    if (g.ao && this.gtao) {
      this.gtao.render(r, this.ping!, from, dt, false);
      from = this.ping!;
    }
    this.worldToClip.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    if (g.motionBlur) {
      if (this.hasPrev) {
        const u = this.blurMat.uniforms;
        u['tColor'].value = from.texture;
        u['tDepth'].value = scene.depthTexture;
        u['uClipToWorld'].value.copy(this.worldToClip).invert();
        u['uPrevWorldToClip'].value.copy(this.prevWorldToClip);
        // the blur of a 1/120 s exposure, however fast the game is running
        u['uShutter'].value = Math.min(2, 1 / 120 / Math.max(dt, 0.001));
        const to = from === this.ping ? this.pong! : this.ping!;
        this.draw(this.blurMat, to);
        from = to;
      }
      this.prevWorldToClip.copy(this.worldToClip);
      this.hasPrev = true;
    }
    let rays = 0;
    if (g.volumetric) {
      const ahead = this.sunView.copy(SUN_AT).applyMatrix4(this.camera.matrixWorldInverse).z < 0;
      const sun = this.sunScreen.copy(SUN_AT).project(this.camera);
      // fade out as the sun leaves the screen, so the rays do not snap off at the edge
      const edge = Math.max(Math.abs(sun.x), Math.abs(sun.y));
      rays = ahead ? 1 - THREE.MathUtils.smoothstep(edge, 1.0, 1.6) : 0;
      if (rays > 0) {
        const u = this.raysMat.uniforms;
        u['tDepth'].value = scene.depthTexture;
        u['uSun'].value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5);
        u['uAspect'].value = this.w / this.h;
        this.draw(this.raysMat, this.rays!);
      }
    }
    // back into the scene's own target, which still has a depth buffer for the hands to use
    if (from !== scene) {
      this.copyMat.uniforms['tColor'].value = from.texture;
      this.draw(this.copyMat, scene);
    }
    if (rays > 0) {
      this.addMat.uniforms['tColor'].value = this.rays!.texture;
      (this.addMat.uniforms['uTint'].value as THREE.Color)
        .copy(this.skyMat.uniforms['uSunColor'].value as THREE.Color)
        .multiplyScalar(0.5 * rays);
      this.draw(this.addMat, scene);
    }
    // nothing reads the depth again, so a multisampled target need not resolve it a second time
    scene.resolveDepthBuffer = false;
    r.setRenderTarget(scene);
    r.clearDepth();
    r.render(hands, handsCamera);
    scene.resolveDepthBuffer = true;

    this.finalMat.uniforms['tColor'].value = scene.texture;
    this.finalMat.uniforms['uGrade'].value = g.grade ? 1 : 0;
    this.draw(this.finalMat, null);
  }

  /**
   * The sky adds light, so the hemisphere lamp gives some back: the room ends up about as bright
   * as it was. Under a roof of lamps the sky gets much less say, or it turns warm wood grey-green.
   */
  private applyAmbient() {
    const sky = this.gfx.sky;
    this.hemi.intensity = this.hemiBase * (sky ? (this.daylight ? 0.8 : 0.92) : 1);
    this.scene.environmentIntensity = this.daylight ? 0.2 : 0.07;
    for (const s of this.alsoLit) s.environmentIntensity = 0.25;
  }

  dispose() {
    this.dropTargets();
    this.dropEnv();
    this.pmrem.dispose();
    this.mirror?.dispose();
    this.quad.dispose();
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.renderer.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(this.renderer);
  }

  private targetsKey() {
    const g = this.gfx;
    return `${+g.ao}${+g.motionBlur}${+g.volumetric}@${this.renderer.getPixelRatio()}`;
  }

  /** Only the targets the passes in use need: each full-size one is the canvas over again. */
  private buildTargets() {
    this.dropTargets();
    this.targetsFor = this.targetsKey();
    const g = this.gfx;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.w = Math.max(1, size.x);
    this.h = Math.max(1, size.y);
    const depth = new THREE.DepthTexture(this.w, this.h);
    depth.type = THREE.UnsignedIntType;
    // Eight-bit sRGB targets: half the memory of floating point, and nothing here is brighter than
    // white for long. The four samples match the canvas's own antialiasing, but a dense screen
    // (two device pixels per CSS pixel) already hides the stair-steps and has four times the
    // pixels to resolve, so it goes without.
    const dense = this.renderer.getPixelRatio() >= 1.75;
    const srgb = { colorSpace: THREE.SRGBColorSpace };
    this.sceneTarget = new THREE.WebGLRenderTarget(this.w, this.h, {
      ...srgb,
      samples: dense ? 0 : 4,
      depthTexture: depth,
    });
    const flat = { ...srgb, depthBuffer: false };
    if (g.ao || g.motionBlur) this.ping = new THREE.WebGLRenderTarget(this.w, this.h, flat);
    if (g.ao && g.motionBlur) this.pong = new THREE.WebGLRenderTarget(this.w, this.h, flat);
    // the rays are a soft glow: a quarter of the size each way is plenty
    if (g.volumetric) {
      this.rays = new THREE.WebGLRenderTarget(Math.ceil(this.w / 4), Math.ceil(this.h / 4), {
        depthBuffer: false,
      });
    }
    if (this.gfx.ao) {
      // shade is blurry by nature: worked out at half size, a quarter of the pixels
      const [aw, ah] = [Math.ceil(this.w / 2), Math.ceil(this.h / 2)];
      this.gtao = new GTAOPass(this.scene, this.camera, aw, ah, { depthTexture: depth });
      this.gtao.blendIntensity = 0.9;
      this.gtao.updateGtaoMaterial({ radius: 0.7, thickness: 1.2, scale: 1.1, samples: 8 });
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6 });
    }
  }

  private dropTargets() {
    for (const t of [this.sceneTarget, this.ping, this.pong, this.rays]) t?.dispose();
    this.sceneTarget?.depthTexture?.dispose();
    this.sceneTarget = this.ping = this.pong = this.rays = null;
    this.targetsFor = '';
    this.gtao?.dispose();
    this.gtao = null;
  }

  private dropEnv() {
    for (const s of [this.scene, ...this.alsoLit]) s.environment = null;
    this.env?.dispose();
    this.env = null;
    this.bakedSky.setRGB(-1, -1, -1);
  }
}

function pass(fragmentShader: string, values: Record<string, unknown>) {
  const uniforms: Record<string, THREE.IUniform> = {};
  for (const k in values) uniforms[k] = { value: values[k] };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: QUAD_VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
}
