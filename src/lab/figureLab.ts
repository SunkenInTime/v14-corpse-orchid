/**
 * Sculpt lab for the clearing's standing figure (dev only, served by Vite at /figure-lab.html).
 * Four views side by side, so silhouette problems show from every angle at once.
 *
 *   ?mode=sil    black figure on white: the silhouette test (default)
 *   ?mode=clay   matte clay with a back rim, parts tinted slightly
 *   ?mode=beauty|matcap    three-point lighting or a studio matcap
 *   ?frame=face|hands      detail framings; add portrait=1 for face-on views
 *   ?mode=ao|edge|wind|part|normals   false colour of one attribute
 *   ?frame=body|head|hem      what each view frames
 *   ?t=2.5       time for the lab's simple wind preview (aWind), 0 = static sculpt
 */
import * as THREE from 'three';
import { loadFigureGeometry, FIGURE_WIND_LOCAL } from '../geometry/figureGeometry.ts';

const q = new URLSearchParams(location.search);
const mode = q.get('mode') ?? 'sil';
const frame = q.get('frame') ?? 'body';
const time = Number(q.get('t') ?? 0);

const MODES: Record<string, number> = { sil: 0, clay: 1, ao: 2, edge: 3, wind: 4, part: 5, beauty: 6, matcap: 7, normals: 8 };

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in float aPart;
in float aWind;
in float aAO;
in float aIris;
out float vIris;
in float aEdge;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uTime;
uniform vec3 uWindDir;
out vec3 vN;
out vec3 vW;
out float vPart;
out float vWind;
out float vAO;
out float vEdge;
void main() {
  vec3 p = position;
  // a crude preview of the shader's billow, only to see that aWind is painted sensibly
  float w = aWind * aWind;
  float wave = sin(uTime * 1.3 - p.y * 2.2 + p.x * 3.0) * 0.5 + sin(uTime * 0.7 + p.x * 1.7) * 0.5;
  p += uWindDir * w * (0.05 + 0.05 * wave) * step(0.001, uTime);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vIris = aIris; vPart = aPart; vWind = aWind; vAO = aAO; vEdge = aEdge;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
in vec3 vN;
in vec3 vW;
in float vPart;
in float vWind;
in float vAO;
in float vIris;
in float vEdge;
uniform int uMode;
uniform vec3 cameraPosition;
uniform mat4 viewMatrix;
out vec4 fragColor;
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  bool back = !gl_FrontFacing;
  if (uMode == 8) { fragColor = vec4(dot(N,V) < 0.0 ? vec3(1.,0.,1.) : N*.5+.5,1.); return; }
  if (back) N = -N;
  if (uMode == 0) { fragColor = vec4(vec3(0.05), 1.0); return; }
  if (uMode == 2) { fragColor = vec4(vec3(vAO), 1.0); return; }
  if (uMode == 3) { fragColor = vec4(mix(vec3(0.15), vec3(1.0, 0.85, 0.2), vEdge), 1.0); return; }
  if (uMode == 4) { fragColor = vec4(mix(vec3(0.15, 0.2, 0.5), vec3(1.0, 0.3, 0.2), vWind), 1.0); return; }
  vec3 partCol[8] = vec3[8](vec3(0.86, 0.86, 0.83), vec3(0.55, 0.6, 0.66), vec3(0.22, 0.23, 0.26), vec3(.88,.80,.755), vec3(.82,.85,.90), mix(vec3(.75,.72,.68),vec3(.09,.095,.115),vIris), vec3(.57,.62,.68), vec3(.99,.98,.96));
  vec3 base = partCol[int(clamp(vPart + 0.5, 0.0, 7.0))];
  if (uMode == 5) { fragColor = vec4(base * (back ? 0.5 : 1.0), 1.0); return; }
  // clay: key from above right, back rim, AO baked in
  vec3 L = normalize(vec3(0.5, 0.8, 0.3));
  float diff = max(dot(N, L), 0.0);
  float rim = pow(1.0 - abs(dot(N, V)), 3.0);
  vec3 col = base * (0.28 + 0.72 * diff) * mix(0.45, 1.0, vAO) + rim * 0.35;
  if (uMode == 6 || uMode == 7) {
    vec3 viewN = normalize(mat3(viewMatrix)*N);
    vec3 viewV = normalize(mat3(viewMatrix)*V);
    vec3 H = normalize(viewV + normalize(vec3(-.55,.8,.7)));
    float key = max(dot(viewN,normalize(vec3(-.55,.8,.7))),0.);
    float fill = max(dot(viewN,normalize(vec3(.7,.3,-.45))),0.);
    if (uMode == 7) base = vec3(.57,.51,.46);
    col = base*(vec3(.36,.37,.40)+vec3(.68,.60,.55)*key+.32*fill)*mix(.45,1.,vAO)
        + pow(max(dot(viewN,H),0.),uMode == 7 ? 24. : 54.)*(uMode == 7 ? .25 : .06) + .08*rim;
  }
  if (uMode == 7) {
    vec3 r = reflect(-normalize(mat3(viewMatrix)*V), normalize(mat3(viewMatrix)*N));
    float sky = smoothstep(-.45,.8,r.y);
    float box = exp(-8.*pow(r.x+.35,2.)-16.*pow(r.y-.58,2.));
    col = (vec3(.22,.20,.19)+vec3(.47,.43,.38)*sky+vec3(.36)*box)*mix(.48,1.,vAO);
  }
  if (vPart > 5.5 && vPart < 6.5 && uMode != 7) col += .28 * pow(max(dot(N,normalize(V+L)),0.),18.);
  if (back && uMode == 1) col = vec3(1.0, 0.0, 1.0); // back faces seen: a hole or a flipped normal
  fragColor = vec4(col, 1.0);
}
`;

async function start() {
  const geo = await loadFigureGeometry();
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uMode: { value: MODES[mode] ?? 0 },
      uTime: { value: time },
      uWindDir: { value: new THREE.Vector3(...FIGURE_WIND_LOCAL) },
    },
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  const scene = new THREE.Scene();
  scene.add(mesh);

  // a ground line for scale: lily heads reach about 0.75 m
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ color: 0xd8dde2 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const lilyLine = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 0.905, 96),
    new THREE.MeshBasicMaterial({ color: 0xc81a24, side: THREE.DoubleSide }),
  );
  lilyLine.rotation.x = -Math.PI / 2;
  lilyLine.position.y = 0.75;
  scene.add(lilyLine);

  const canvas = document.createElement('canvas');
  document.body.style.margin = '0';
  document.body.style.background = '#f4f6f5';
  document.body.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0xf4f6f5);
  renderer.setScissorTest(true);

  // View directions, as the angle of the camera around him (0 = in front of him, +90 = on his left).
  // 'scene' is where the clearing's main camera sees him from: behind and to his left.
  const VIEWS: Array<{ label: string; ang: number }> = [
    { label: 'scene (Kaneki POV)', ang: 120 },
    { label: 'his left, pure profile', ang: 90 },
    { label: 'front 3/4 (his right)', ang: -35 },
    { label: 'back', ang: 180 },
  ];
  const target =
    frame === 'face' ? new THREE.Vector3(.035,1.708,.075) : frame === 'hands' ? new THREE.Vector3(.243,.845,.07) : frame === 'head' ? new THREE.Vector3(0, 1.62, 0.02) : frame === 'hem' ? new THREE.Vector3(0.05, 0.45, 0.15) : new THREE.Vector3(0, 0.95, 0.1);
  const span = frame === 'face' ? .50 : frame === 'hands' ? .47 : frame === 'head' ? 0.62 : frame === 'hem' ? 1.2 : 2.15;
  const cam = new THREE.PerspectiveCamera(22, 1, 0.05, 50);
  const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(11));

  const labels = document.createElement('div');
  labels.style.cssText = 'position:fixed;inset:0;display:grid;grid-template-columns:repeat(4,1fr);pointer-events:none;font:13px system-ui;color:#555';
  for (const v of VIEWS) {
    const d = document.createElement('div');
    d.textContent = `${q.has("portrait") ? "portrait " + [30,0,60,90][VIEWS.indexOf(v)] + "°" : v.label} · ${mode} · ${frame}`;
    d.style.padding = '8px';
    labels.append(d);
  }
  document.body.append(labels);

  function render(): void {
    const W = innerWidth;
    const H = innerHeight;
    const w = Math.floor(W / VIEWS.length);
    VIEWS.forEach((v, i) => {
      const a = THREE.MathUtils.degToRad(q.has('portrait') ? [30, 0, 60, 90][i] : v.ang);
      cam.aspect = w / H;
      if (frame === "hands") target.x = Math.sin(a) < 0 ? -.25 : .24;
      cam.position.set(target.x + Math.sin(a) * dist, target.y + (frame === 'body' ? 0.05 : 0.02), target.z + Math.cos(a) * dist);
      cam.lookAt(target);
      cam.updateProjectionMatrix();
      renderer.setViewport(i * w, 0, w, H);
      renderer.setScissor(i * w, 0, w, H);
      renderer.render(scene, cam);
    });
  }
  render();
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    render();
  });
  const index = geo.getIndex();
  const tris = (index ? index.count : geo.getAttribute('position').count) / 3;
  document.title = `figure lab · ${tris} tris`;

}
void start();
