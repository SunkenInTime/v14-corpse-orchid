/**
 * The one physical light rig of the chiaroscuro scene. It owns two maps every surface and
 * the lens pass read through `caveLight()` (shaders/commonV2.ts):
 *
 *  - the BEAM SHADOW MAP: depth of the scene seen from the shaft's source, orthographic,
 *    redrawn every frame. Anything registered with `addCaster` is in it: Arima, IXA, the
 *    steel, the flower heads near the pool. It gives Arima's shadow on the flowers and the
 *    dark wedge he cuts out of the lit air.
 *  - the PLAN MAP: the ground seen from above. Red = how much of the pool's glow reaches each
 *    spot (the pillars throw radial shadows away from the shaft like cathedral spokes),
 *    green / blue = red and pale light bounced off the flowers there (blurred), alpha = how
 *    red the flowers around are (blurred). Redrawn only when something it depends on changes.
 */
import * as THREE from 'three';
import { REALITY_WAVE_GLSL } from './corpseMoundMath.ts';
import { Fullscreen, passMaterial } from './fullscreen.ts';
import { BEAM, PLAN } from './layoutV2.ts';
import { LIGHT_COMMON_V2_GLSL } from './shaders/commonV2.ts';
import type { V2Uniforms } from './uniformsV2.ts';

/** Objects on this layer are drawn into the beam shadow map. */
export const SHADOW_LAYER = 1;

export interface LightRig {
  /**
   * Put a mesh in the beam shadow map. `depthMaterial` draws it there (give one whenever the
   * vertex shader moves vertices: wind, instancing with custom attributes, a stepped coat);
   * without it a plain rigid depth material is used.
   * The shadow pass uses an ORTHOGRAPHIC camera looking down the shaft: a vertex shader that
   * sizes things in screen pixels must not do so here (uBeamShape.z * 2 / 1024 m is one texel).
   */
  addCaster(mesh: THREE.Mesh, depthMaterial?: THREE.Material): void;
  /** The plan map depends on Crimson Bloom and the casters: call when either changes. */
  markPlanDirty(): void;
  /** Redraw the maps. Call once a frame, before the scene is drawn. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void;
  readonly shadowCamera: THREE.OrthographicCamera;
  readonly shadowTarget: THREE.WebGLRenderTarget;
  readonly planTarget: THREE.WebGLRenderTarget;
}

const RIGID_DEPTH_VERT = /* glsl */ `
precision highp float;
in vec3 position;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }
`;

/** Options every beam-shadow depth material should share (slope bias, both faces, no colour). */
export const SHADOW_MATERIAL_OPTIONS = {
  side: THREE.DoubleSide,
  colorWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: 1.5,
  polygonOffsetUnits: 2,
} as const;

const PLAN_RAW_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;
${LIGHT_COMMON_V2_GLSL}
${REALITY_WAVE_GLSL}
// the pool is not a point: its glow leaves a disc about this wide, which softens the spokes
const float SRC_R = 1.1;
void main() {
  vec2 P = uPlanRect.xy + vUv / uPlanRect.zw;
  vec2 S = uBeamFoot.xz;
  vec2 sp = P - S;
  float dsp = length(sp);
  vec2 dir = sp / max(dsp, 1e-4);
  float vis = 1.0;
  for (int i = 0; i < MAX_CASTERS; i++) {
    vec4 c = uCasters[i];
    if (c.z <= 0.0) continue;
    vec2 sc = c.xy - S;
    float along = dot(sc, dir);
    if (along <= 0.0) continue;
    float perp = abs(sc.x * dir.y - sc.y * dir.x);
    float beyond = dsp - along;
    float r = c.w;
    float pen = SRC_R * clamp(max(beyond, 0.0) / max(along, 0.5), 0.0, 2.5) + 0.05;
    float occ = (1.0 - smoothstep(r - pen, r + pen * 0.6, perp)) * smoothstep(-0.6 * r, 0.3 * r, beyond);
    vis *= 1.0 - occ;
  }
  // the red tide counts as red: stained flowers throw scarlet on the ground and the air under them
  float crim = max(crimsonLocal(P), waveLocal(uStainFront, realityFieldAt(P)));
  // light landing on the flower heads here: the shaft itself, and a little of the pool's glow
  // in the void there are no columns left to throw spokes
  vis = mix(vis, 1.0, uVoid);
  float pool = beamCookie(vec3(P.x, groundY(P) + 0.55, P.y)) + 0.16 * radialFalloff(dsp) * vis;
  fragColor = vec4(vis, crim, pool, 1.0);
}
`;

const PLAN_BLUR_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform vec2 uStep;     // one texel along the blur direction
uniform float uFirst;   // 1: source is the raw map (vis, crimson, pool light)
void main() {
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = -8; i <= 8; i++) {
    float fi = float(i);
    float w = exp(-fi * fi / 26.0);
    vec4 s = texture(uSrc, vUv + uStep * fi * 2.4);
    acc += (uFirst > 0.5 ? vec3(s.g * s.b, (1.0 - s.g) * s.b, s.g) : s.gba) * w;
    wsum += w;
  }
  // the spokes stay nearly as sharp as they were drawn
  float r = texture(uSrc, vUv).r * 0.5 + texture(uSrc, vUv + uStep).r * 0.25 + texture(uSrc, vUv - uStep).r * 0.25;
  fragColor = vec4(r, acc / wsum);
}
`;

export function createLightRig(u: V2Uniforms): LightRig {
  // ---------------------------------------------------------------- beam shadow map
  const foot = new THREE.Vector3(...BEAM.foot);
  const dir = new THREE.Vector3(...BEAM.dir);
  const h = BEAM.shadowHalf;
  const shadowCamera = new THREE.OrthographicCamera(-h, h, h, -h, BEAM.near, BEAM.far);
  shadowCamera.position.copy(foot).addScaledVector(dir, BEAM.dist);
  shadowCamera.lookAt(foot);
  shadowCamera.updateMatrixWorld();
  shadowCamera.updateProjectionMatrix();
  shadowCamera.layers.set(SHADOW_LAYER);

  const depthTexture = new THREE.DepthTexture(BEAM.shadowSize, BEAM.shadowSize, THREE.UnsignedIntType);
  depthTexture.compareFunction = THREE.LessEqualCompare;
  depthTexture.minFilter = THREE.LinearFilter;
  depthTexture.magFilter = THREE.LinearFilter;
  const shadowTarget = new THREE.WebGLRenderTarget(BEAM.shadowSize, BEAM.shadowSize, {
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture,
    generateMipmaps: false,
  });
  shadowTarget.texture.name = 'beam-shadow-colour';

  u.uBeamShadow.value = depthTexture;
  u.uBeamMatrix.value
    .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    .multiply(shadowCamera.projectionMatrix)
    .multiply(shadowCamera.matrixWorldInverse);

  const rigidDepth = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: RIGID_DEPTH_VERT,
    fragmentShader: 'precision mediump float;\nout vec4 fragColor;\nvoid main() { fragColor = vec4(0.0); }',
    ...SHADOW_MATERIAL_OPTIONS,
  });
  rigidDepth.name = 'beam-shadow-rigid';

  const casters: Array<{ mesh: THREE.Mesh; depth: THREE.Material; lit: THREE.Material | THREE.Material[] }> = [];

  // ---------------------------------------------------------------- plan map
  const planOpts = {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    generateMipmaps: false,
  } as const;
  const planRaw = new THREE.WebGLRenderTarget(PLAN.texels, PLAN.texels, planOpts);
  const planTmp = new THREE.WebGLRenderTarget(PLAN.texels, PLAN.texels, planOpts);
  const planTarget = new THREE.WebGLRenderTarget(PLAN.texels, PLAN.texels, planOpts);
  u.uPlanMap.value = planTarget.texture;

  const rawMat = passMaterial(PLAN_RAW_FRAG, { ...u });
  const blurUniforms = {
    uSrc: { value: null as THREE.Texture | null },
    uStep: { value: new THREE.Vector2() },
    uFirst: { value: 0 },
  };
  const blurMat = passMaterial(PLAN_BLUR_FRAG, blurUniforms);
  const fs = new Fullscreen();
  let planDirty = true;

  const clearColor = new THREE.Color();

  return {
    shadowCamera,
    shadowTarget,
    planTarget,
    addCaster(mesh, depthMaterial) {
      mesh.layers.enable(SHADOW_LAYER);
      casters.push({ mesh, depth: depthMaterial ?? rigidDepth, lit: mesh.material });
    },
    markPlanDirty() {
      planDirty = true;
    },
    update(renderer, scene) {
      const prevTarget = renderer.getRenderTarget();
      renderer.getClearColor(clearColor);
      const clearAlpha = renderer.getClearAlpha();

      if (planDirty) {
        planDirty = false;
        fs.render(renderer, rawMat, planRaw);
        blurUniforms.uSrc.value = planRaw.texture;
        blurUniforms.uStep.value.set(1 / PLAN.texels, 0);
        blurUniforms.uFirst.value = 1;
        fs.render(renderer, blurMat, planTmp);
        blurUniforms.uSrc.value = planTmp.texture;
        blurUniforms.uStep.value.set(0, 1 / PLAN.texels);
        blurUniforms.uFirst.value = 0;
        fs.render(renderer, blurMat, planTarget);
      }

      for (const c of casters) {
        c.lit = c.mesh.material;
        c.mesh.material = c.depth;
      }
      renderer.setRenderTarget(shadowTarget);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, shadowCamera);
      for (const c of casters) c.mesh.material = c.lit;

      renderer.setClearColor(clearColor, clearAlpha);
      renderer.setRenderTarget(prevTarget);
    },
  };
}
