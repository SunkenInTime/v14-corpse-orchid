/**
 * What is in the air that is not marched by the lens pass: the well's sky behind everything
 * (so multisampled edges resolve against the right colour) and dust motes that light up as
 * they drift through the shaft.
 */
import * as THREE from 'three';
import { BEAM } from './layoutV2.ts';
import { LIGHT_COMMON_V2_GLSL } from './shaders/commonV2.ts';
import type { V2Uniforms } from './uniformsV2.ts';

const SKY_VERT = /* glsl */ `
precision highp float;
in vec3 position;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
out vec3 vDir;
void main() {
  vDir = position;
  vec4 clip = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0);
  gl_Position = clip.xyww;
  gl_Position.z = clip.w * 0.999995;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
in vec3 vDir;
out vec4 fragColor;
${LIGHT_COMMON_V2_GLSL}
void main() { fragColor = vec4(wellSky(normalize(vDir)), 0.0); }
`;

const MOTE_VERT = /* glsl */ `
precision highp float;
in vec3 position;      // home position inside the box
in vec4 aMote;         // x seed, y size 0..1, z speed, w unused
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
${LIGHT_COMMON_V2_GLSL}
out vec3 vLight;
out float vAlpha;

void main() {
  float t = uTime * aMote.z;
  float s = aMote.x * 61.0;
  vec3 off = vec3(
    sin(t * 0.21 + s) * 0.9 + sin(t * 0.53 + s * 1.7) * 0.35 - t * 0.10,
    sin(t * 0.17 + s * 2.3) * 0.5 + t * 0.045,
    cos(t * 0.19 + s * 0.7) * 0.9 + cos(t * 0.47 + s * 2.9) * 0.3 - t * 0.035);
  vec3 p = uBoxMin + mod(position + off - uBoxMin, uBoxSize);
  vec4 vp = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * vp;
  float d = max(-vp.z, 0.01);
  float px = mix(0.004, 0.011, aMote.y) * projectionMatrix[1][1] * 0.5 * uResolution.y / d;
  gl_PointSize = clamp(px * 2.2, 1.0, 4.5);
  vec3 b = (p - uBoxMin) / uBoxSize;
  float seam = smoothstep(0.0, 0.06, min(min(b.x, b.y), b.z)) * smoothstep(1.0, 0.94, max(max(b.x, b.y), b.z));
  vAlpha = smoothstep(1.2, 4.0, d) * seam * clamp(px * 2.2, 0.0, 1.0) * (1.0 - smoothstep(30.0, 70.0, d));

  // dust is lit like everything else: dim in the well's shade, a spark inside the shaft
  vec3 V = normalize(p - cameraPosition);
  float ck = beamCookie(p);
  float sh = 1.0;
  if (ck > 0.002) {
    vec4 sm = uBeamMatrix * vec4(p, 1.0);
    sh = texture(uBeamShadow, sm.xyz);
  }
  float fwd = pow(clamp(dot(V, uBeamDir) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  float twinkle = 0.7 + 0.3 * sin(uTime * (1.3 + aMote.x * 2.0) + aMote.x * 40.0);
  vLight = WELL_COL * wellAt(p.y) * 0.55 + BEAM_COL * (ck * sh * uBeamPower * (0.12 + 0.5 * fwd) * twinkle);
}
`;

const MOTE_FRAG = /* glsl */ `
precision highp float;
in vec3 vLight;
in float vAlpha;
out vec4 fragColor;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * 3.2) * vAlpha * 0.5;
  // premultiplied; alpha here only dims what is behind, it never touches the ink mask
  fragColor = vec4(vLight * a, a);
}
`;

function motes(count: number, box: THREE.Box3, seed: number): THREE.BufferGeometry {
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const size = box.getSize(new THREE.Vector3());
  const pos = new Float32Array(count * 3);
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = box.min.x + rnd() * size.x;
    pos[i * 3 + 1] = box.min.y + Math.pow(rnd(), 1.6) * size.y;
    pos[i * 3 + 2] = box.min.z + rnd() * size.z;
    data[i * 4] = rnd();
    data[i * 4 + 1] = rnd();
    data[i * 4 + 2] = 0.6 + rnd() * 0.8;
    data[i * 4 + 3] = 0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aMote', new THREE.BufferAttribute(data, 4));
  return g;
}

export function createAtmosphereV2(u: V2Uniforms): THREE.Group {
  const group = new THREE.Group();
  group.name = 'atmosphere';

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(10, 48, 24),
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: { ...u },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
    }),
  );
  sky.name = 'atmo-sky';
  sky.frustumCulled = false;
  sky.renderOrder = 10;
  group.add(sky);

  // the room's dust, and a denser cloud of it around the lower shaft
  const room = new THREE.Box3(new THREE.Vector3(-14, 0.25, -30), new THREE.Vector3(14, 8.5, 8));
  const [fx, fy, fz] = BEAM.foot;
  const shaft = new THREE.Box3(new THREE.Vector3(fx - 3.4, fy + 0.3, fz - 7.5), new THREE.Vector3(fx + 3.4, fy + 9.5, fz + 3.2));
  for (const [count, box, seed] of [
    [900, room, 1234567],
    [1100, shaft, 7654321],
  ] as const) {
    const points = new THREE.Points(
      motes(count, box, seed),
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        uniforms: { ...u, uBoxMin: { value: box.min.clone() }, uBoxSize: { value: box.getSize(new THREE.Vector3()) } },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      }),
    );
    points.name = 'atmo-motes';
    points.frustumCulled = false;
    points.renderOrder = 40;
    group.add(points);
  }
  return group;
}
