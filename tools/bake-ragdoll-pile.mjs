// Node 24+, run from any directory. Coordinates and bone offsets are metres, Y up.
import fs from 'node:fs';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import { MeshoptSimplifier as simplify } from 'three/addons/libs/meshopt_simplifier.module.js';
// the mound as sculpted: `moundHeight` now carries the crest this bake measured (ARIMA_CREST_Y)
import { moundBaseHeight as moundHeight, isOutsideSteel } from '../src/v2/corpseMoundMath.ts';
import { HERO, ARIMA } from '../src/v2/layoutV2.ts';
import { PILLARS, CONDUITS, POV_EYE } from '../src/scene/layout.ts';

const asset = name => new URL('./corpse-assets/' + name, import.meta.url);
const output = new URL('../public/corpses/', import.meta.url);
const v = (x,y,z) => new T.Vector3(x,y,z);
const Q = () => new T.Quaternion();
const unit = v(1,1,1), up = v(0,1,0), X = v(1,0,0), Z = v(0,0,1);
const rot = (axis,angle) => Q().setFromAxisAngle(axis,angle);
const matrix = (p,q) => new T.Matrix4().compose(p,q,unit);
const delta = (a,b) => a.clone().sub(b);
const bound = (n,a=0,b=1) => Math.min(b,Math.max(a,n));
let state = 138;
function random() {
  state = (Math.imul(state,1664525) + 1013904223) >>> 0;
  return state / 4294967296;
}
const range = (a,b) => a+(b-a)*random();
const pick = a => a[Math.floor(random()*a.length)];
await Promise.all([R.init(), simplify.ready]);

// GLB accessors may be strided or sparse. Morph displacements use normalized int16.
function readAsset(name) {
  const bytes = fs.readFileSync(asset(name+'.glb'));
  const jsonLength = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20,20+jsonLength));
  function accessor(i) {
    const a = doc.accessors[i], view = doc.bufferViews[a.bufferView];
    const ArrayType = ({5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType];
    const size = ({SCALAR:1,VEC3:3,VEC4:4,MAT4:16})[a.type];
    const binStart=bytes.byteOffset+28+jsonLength;
    function read(view,type,count,size,offset=0) {
      if(!view) return new type(count*size);
      const stride=view.byteStride/type.BYTES_PER_ELEMENT || size;
      const raw=new type(bytes.buffer,binStart+(view.byteOffset||0)+offset,(count-1)*stride+size);
      return stride===size?raw:type.from({length:count*size},(_,k)=>raw[Math.floor(k/size)*stride+k%size]);
    }
    let raw=read(view,ArrayType,a.count,size,a.byteOffset);
    if(a.sparse) {
      const {count,indices,values}=a.sparse;
      const idx=read(doc.bufferViews[indices.bufferView],({5121:Uint8Array,5123:Uint16Array,5125:Uint32Array})[indices.componentType],count,1,indices.byteOffset);
      const vals=read(doc.bufferViews[values.bufferView],ArrayType,count,size,values.byteOffset);
      raw=raw.slice();
      for(let k=0;k<count;k++) raw.set(vals.subarray(k*size,k*size+size),idx[k]*size);
    }
    return a.normalized ? Float32Array.from(raw,n=>a.componentType===5122 ? Math.max(-1,n/32767) : n/255) : raw;
  }
  const skin = doc.skins[0], names = skin.joints.map(i=>doc.nodes[i].name);
  const inv = accessor(skin.inverseBindMatrices);
  const bind = Object.fromEntries(names.map((n,i)=>[n,new T.Matrix4().fromArray(inv,i*16).invert()]));
  const parents = {};
  for (const n of doc.nodes) for (const i of n.children||[]) parents[doc.nodes[i].name]=n.name;
  const mesh = doc.meshes[0], prim = mesh.primitives[0], attr = prim.attributes;
  const pos = accessor(attr.POSITION), joints = accessor(attr.JOINTS_0), weights = accessor(attr.WEIGHTS_0);
  const dom = Array.from({length:pos.length/3},(_,i)=>{
    let best=0;
    for(let k=1;k<4;k++) if(weights[i*4+k]>weights[i*4+best]) best=k;
    return names[joints[i*4+best]];
  });
  const indices=accessor(prim.indices), visible=[];
  function exposed(i) {
    return /^(head|neck|hand|index|middle|ring|pinky|thumb)/.test(dom[i]) ||
      (dom[i].startsWith('lowerarm') && v().fromArray(pos,3*i).distanceTo(v().setFromMatrixPosition(bind['hand'+dom[i].slice(-2)]))<.072);
  }
  for(let i=0;i<indices.length;i+=3) {
    const t=indices.subarray(i,i+3);
    if(name!=='base_body'||t.some(exposed)) visible.push(...t);
  }
  const morphs={};
  for(const [i,n] of (mesh.extras?.targetNames||[]).entries())
    if(/^(gender_|height_|weight_max$|muscle_max$)/.test(n)) morphs[n]=accessor(prim.targets[i].POSITION);
  const lod = (ratio,source=visible) => simplify.simplifySloppy(new Uint32Array(source),pos,3,null,3*Math.floor(source.length/3*ratio),1)[0];
  const cutLods={};
  if(name==='base_body') for(const side of ['_l','_r']) for(const limb of ['calf','thigh','lowerarm']) {
    const n=limb+side, origin=v().setFromMatrixPosition(bind[n]);
    if(limb==='thigh') origin.lerp(v().setFromMatrixPosition(bind['calf'+side]),.47);
    const band=[];
    for(let i=0;i<indices.length;i+=3) {
      const tri=indices.subarray(i,i+3);
      if(!tri.some(exposed) && tri.some(j=>v().fromArray(pos,j*3).distanceTo(origin)<.125)) band.push(...tri);
    }
    cutLods[n]=[lod(.42,band),lod(.26,band)];
  }
  return {bind,parents,names,pos,joints,weights,dom,morphs,cutLods,lods:[lod(.285),lod(.14),name==='base_body'?new Uint32Array(visible):lod(.70)]};
}
const models = {};
for(const name of fs.readdirSync(asset('')).filter(p=>p.endsWith('.glb'))) models[name.slice(0,-4)] = readAsset(name.slice(0,-4));
const rig=models.base_body;
const rest=Object.fromEntries(rig.names.map(n=>[n,v().setFromMatrixPosition(rig.bind[n])]));
const radii=Object.fromEntries(JSON.parse(fs.readFileSync(asset('body_colliders.json'))).capsules.map(c=>[c.name,c.radius]));
const world=new R.World({x:0,y:-9.81,z:0});
world.numSolverIterations=8;
const ground=(x,z)=>Math.max(0,moundHeight(x,z)-.32);
const floorPos=[],floorIdx=[];
for(let j=0;j<=80;j++) for(let i=0;i<=80;i++) {
  const x=i*.4-16,z=j*.4-18,k=j*81+i;
  floorPos.push(x,ground(x,z),z);
  if(i&&j) floorIdx.push(k-82,k-1,k,k-82,k,k-81);
}
world.createCollider(R.ColliderDesc.trimesh(new Float32Array(floorPos),new Uint32Array(floorIdx)).setFriction(.95));
for(const [list,r] of [[PILLARS,1.62],[CONDUITS,.3]]) for(const p of list)
  world.createCollider(R.ColliderDesc.cylinder(5,p.s*r+.07).setTranslation(p.x,5,p.z));

// Orient the hero forearm around the anatomical hand plane before dropping the torso.
function heroForearm() {
  const forward=delta(rest.middle_01_l,rest.hand_l).normalize();
  const side=delta(rest.pinky_01_l,rest.index_01_l);
  side.addScaledVector(forward,-side.dot(forward)).normalize();
  const basis=new T.Matrix4().makeBasis(side,v().crossVectors(forward,side),forward);
  const targetForward=v(-.36,-.12,.92).normalize();
  const targetSide=v().crossVectors(up,targetForward).normalize();
  const target=new T.Matrix4().makeBasis(targetSide,v().crossVectors(targetForward,targetSide),targetForward);
  return Q().setFromRotationMatrix(target.multiply(basis.transpose()));
}
const bodies=[];
function spawn(id,wave) {
  const hero=id===0, footing=id%36===1 && wave<4;
  let x,z;
  do {
    x=range(-8,9); z=wave===4?range(-9.3,-4.9):range(-7.1,5.55);
  } while(!isOutsideSteel(x,z,1.15)||Math.hypot(x-HERO.hand[0],z-HERO.hand[2])<1.75);
  if(footing){x=ARIMA.x+range(-.1,.1);z=ARIMA.z;}
  if(hero){x=HERO.hand[0];z=HERO.hand[2]-.65;}
  const clan=hero?0:pick([0,0,0,0,0,0,0,0,0,1,1,1,1,1,1,1,1,2,2,2]);
  const cut=id%7===2||id%7===5?pick(['calf','thigh','lowerarm'])+pick(['_l','_r']):null;
  const morphs={[pick(['gender_male','gender_female'])]:range(.16,.46),[pick(['height_short','height_tall'])]:range(.015,.07),weight_max:range(0,.17),muscle_max:range(0,.18)};
  const baseQ=rot(up,hero?-.95:range(-3.14,3.14)).multiply(rot(X,hero?-1.5:pick([-1,1])*range(.9,1.92))).multiply(rot(Z,hero?0:range(-.6,.6)));
  const start=v(x,ground(x,z)+.72+wave*.16,z);
  const seg={};
  const detachedShift=v(range(-.85,.85),.38,range(-.65,.65));
  function segment(name,parent,a,b,r,axis,angle=0,limits=null) {
    const prev=seg[parent], broken=name===cut && !name.startsWith('thigh') || name==='split';
    const q=hero && name==='lowerarm_l'?heroForearm():(prev?prev.q:baseQ).clone().multiply(rot(axis||X,angle));
    const p=prev?delta(a,prev.a).applyQuaternion(prev.q).add(prev.p):start.clone();
    if(broken) p.add(detachedShift);
    const rb=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...p.toArray()).setRotation(q).setAngularDamping(5).setLinearDamping(.5));
    const along=delta(b,a),length=along.length();
    const mid=along.clone().multiplyScalar(.5);
    const shape=R.ColliderDesc.capsule(Math.max(.002,length*.5-r*.52),r).setTranslation(...mid.toArray()).setRotation(Q().setFromUnitVectors(up,along.normalize())).setDensity(900).setFriction(.9).setRestitution(.02);
    world.createCollider(shape,rb);
    if(prev&&!broken) {
      const offset=delta(a,prev.a);
      const spherical=(!hero && name.startsWith('upperarm')) || (hero && name==='lowerarm_l');
      const joint=limits && !spherical?R.JointData.revolute(offset,v(),axis):R.JointData.spherical(offset,v());
      const link=world.createImpulseJoint(joint,prev.rb,rb,true);
      link.setContactsEnabled(false);
      if(limits&&!spherical) link.setLimits(...limits);
    }
    seg[name]={rb,a,p,q,parent};
  }
  segment('pelvis',null,rest.pelvis,rest.spine_02,.132);
  segment('spine_02','pelvis',rest.spine_02,rest.neck_01,.147,X,range(-.12,.13),[-.28,.28]);
  segment('head','spine_02',rest.head,rest.head.clone().add(v(0,.14,0)),radii.head+.014,up,range(-.5,.5),[-.85,.85]);
  for(const s of ['_l','_r']) {
    const l=s==='_l'?1:-1;
    const arm='upperarm'+s,elbow='lowerarm'+s,hand='hand'+s,thigh='thigh'+s,knee='calf'+s,foot='foot'+s;
    segment(arm,'spine_02',rest[arm],rest[elbow],radii[arm]+.018,Z,l*(hero?.9:range(-.15,1.0)),l>0?[-.24,1.5]:[-1.5,.24]);
    segment(elbow,arm,rest[elbow],rest[hand].clone().lerp(rest['middle_03'+s],.82),radii[elbow]+.014,X,hero?-.18:range(-1.35,-.15),[-1.95,.1]);
    const mid=rest[thigh].clone().lerp(rest[knee],.47);
    segment(thigh,'pelvis',rest[thigh],cut===thigh?mid:rest[knee],radii[thigh]+.028,X,range(-.9,.12),[-1.45,.3]);
    if(cut===thigh) segment('split',thigh,mid,rest[knee],radii[thigh]+.014);
    segment(knee,cut===thigh?'split':thigh,rest[knee],rest[foot],radii[knee]+.023,X,range(.12,1.2),[-.02,1.98]);
    segment(foot,knee,rest[foot],rest['ball'+s],radii[foot]+.017,X,0,[-.27,.3]);
  }
  if(hero) {
    const arm=seg.lowerarm_l;
    const palm=rest.hand_l.clone().lerp(rest.middle_01_l,.6);
    const offset=v().fromArray(HERO.hand).sub(delta(palm,arm.a).applyQuaternion(arm.q).add(arm.p));
    for(const s of Object.values(seg)) s.rb.setTranslation(s.p.add(offset),true);
    arm.rb.setBodyType(R.RigidBodyType.Fixed,true);
  }
  const garments=[['trenchcoat','jeans','boots'],['hoodie','jeans',pick(['boots','shoes'])],['jacket','shirt','jeans','shoes']][clan];
  bodies.push({id,hero,clan,cut,seg,morphs,lod:hero?2:Math.hypot(x-POV_EYE[0],z-POV_EYE[2])>8.5?1:0,
    garments:['base_body',...garments.map(n=>'clothing_'+n),pick(['hair_short02','hair_long01'])],seed:random(),tone:range(.12,.32)+clan*.24});
}

for(let wave=0;wave<5;wave++) {
  for(let i=0;i<36;i++) spawn(wave*36+i,wave);
  // Spherical shoulders can swing out of plane. Restore excessive twist softly.
  const shoulders=bodies.slice(-36).filter(b=>!b.hero).flatMap(b=>['upperarm_l','upperarm_r'].map(n=>{
    const arm=b.seg[n],chest=b.seg.spine_02;
    return {arm,chest,neutral:chest.q.clone().invert().multiply(arm.q)};
  }));
  for(let i=0;i<96;i++) {
    for(const {arm,chest,neutral} of shoulders) {
      const error=Q().copy(chest.rb.rotation()).multiply(neutral).multiply(Q().copy(arm.rb.rotation()).invert());
      if(error.w<0) error.set(-error.x,-error.y,-error.z,-error.w);
      const angle=2*Math.acos(bound(error.w,-1,1));
      if(angle>1.1) {
        const impulse=v(error.x,error.y,error.z).normalize().multiplyScalar(.018*(angle-1.1));
        arm.rb.applyTorqueImpulse(impulse,true);
        chest.rb.applyTorqueImpulse(impulse.negate(),true);
      }
    }
    world.step();
  }
  for(const body of bodies.slice(-36)) {
    const {hero,seg}=body;
    let offset=v();
    if(hero) {
      const arm=seg.lowerarm_l;
      const palm=rest.hand_l.clone().lerp(rest.middle_01_l,.6);
      const where=delta(palm,arm.a).applyQuaternion(arm.rb.rotation()).add(arm.rb.translation());
      offset=v().fromArray(HERO.hand).sub(where);
    }
    for(const s of Object.values(seg)) {
      s.q=Q().copy(s.rb.rotation()); s.p=v().copy(s.rb.translation()).add(offset);
      if(!s.p.toArray().every(Number.isFinite)||s.p.length()>24||s.p.y<-.35) throw Error('Unstable ragdoll '+body.id);
      s.rb.setBodyType(R.RigidBodyType.Fixed,true);
      s.rb.setTranslation(s.p,true);
      s.mat=matrix(s.p,s.q).multiply(new T.Matrix4().makeTranslation(...s.a.clone().negate().toArray()));
    }
  }
  console.log('Settled wave',wave+1);
}

function palette(body) {
  const {cut,seg,hero}=body;
  const root=cut?.startsWith('thigh')?'split':cut;
  const stump=root && seg[seg[root].parent];
  const detached=root && seg[root].mat.clone().multiply(stump.mat.clone().invert());
  const undo=detached?.clone().invert();
  const splitPoint=root && seg[root].a;
  const axis=cut && delta(rest[cut.startsWith('thigh')?'calf'+cut.slice(-2):cut.startsWith('calf')?'foot'+cut.slice(-2):'hand'+cut.slice(-2)],rest[cut]).normalize();
  function owner(n) {
    if(seg[n]) return n;
    if(n==='Root') return 'pelvis';
    if(n==='neck_01'||n==='spine_03'||n.startsWith('clavicle')) return 'spine_02';
    if(n.startsWith('hand')) return 'lowerarm'+n.slice(-2);
    return owner(rig.parents[n]);
  }
  function descendant(n) {
    while(n) { if(n===root) return true; n=seg[n]?.parent; }
    return false;
  }
  const bones={};
  function bone(n) {
    if(bones[n]) return bones[n];
    const o=owner(n);
    let m=seg[o].mat.clone();
    if(root&&descendant(o)) m.premultiply(undo);
    if(/^(thumb|index|middle|ring|pinky)/.test(n)) {
      m=bone(rig.parents[n]).clone().multiply(rig.bind[n]).multiply(new T.Matrix4().makeRotationX(hero?.14:.10+.32*body.seed)).multiply(rig.bind[n].clone().invert());
      if(hero && n==='thumb_01_l') {
        const pivot=rest[n].clone().applyMatrix4(m);
        const along=rest.thumb_03_l.clone().applyMatrix4(m).sub(pivot).normalize();
        const splay=Q().setFromUnitVectors(along,v(-.89,-.19,.41).normalize());
        m.premultiply(matrix(pivot,splay).multiply(new T.Matrix4().makeTranslation(...pivot.clone().negate().toArray())));
      }
    }
    return bones[n]=m;
  }
  for(const n of rig.names) bone(n);
  function distance(n,p) {
    if(!cut) return -2;
    const o=owner(n);
    if(o===cut||o===seg[root].parent||descendant(o)) {
      if(n==='pelvis' && cut.startsWith('thigh')) return -1;
      return delta(p,splitPoint).dot(axis);
    }
    return -1;
  }
  return {bones,detached,distance};
}
function batch() { return {p:[],n:[],area:[],meta:[],extra:[],idx:[]}; }
const pile=batch(),hand=batch(),masks=[];
let heroAnchor;
function addVertex(dst,p,part,blood,body) {
  const i=dst.p.length/3;
  dst.p.push(p.x,p.y,p.z);
  dst.n.push(0,0,0); dst.area.push(0);
  dst.meta.push(part,0,blood,0);
  dst.extra.push(body.seed,body.tone,body.clan*.5,body.cut?1:0);
  return i;
}
function bakeGarment(body,key,pose) {
  const mesh=models[key], adjacent=mesh.cutLods[body.cut]?.[body.lod];
  const idx=adjacent?[...mesh.lods[body.lod],...adjacent]:mesh.lods[body.lod];
  const mats=mesh.names.map(n=>pose.bones[n]);
  const part=key==='base_body'?3:key.startsWith('hair')?4:/boots|shoes/.test(key)?2:/jeans|shirt/.test(key)?1:0;
  const morphs=Object.entries(body.morphs).filter(([k])=>mesh.morphs[k]);
  const verts=new Map(), caches=[new Map(),new Map()], cuts=new Map(), edges=[];
  function vertex(i) {
    if(verts.has(i)) return verts.get(i);
    const src=v().fromArray(mesh.pos,i*3),p=src.clone();
    for(const [k,w] of morphs) p.addScaledVector(v().fromArray(mesh.morphs[k],i*3),w);
    const out=v();
    for(let j=0;j<4;j++) {
      const w=mesh.weights[4*i+j];
      if(w) out.addScaledVector(p.clone().applyMatrix4(mats[mesh.joints[4*i+j]]),w);
    }
    const n=mesh.dom[i],s=pose.distance(n,src);
    const digit=body.hero && /^(thumb|index|middle|ring|pinky)_03_l$/.test(n);
    const tipDistance= digit ? delta(src,rest[n]).dot(delta(rest[n],rest[n.replace('03','02')]).normalize()) : 0;
    if(digit) {
      body.tips??={};
      if(!body.tips[n] || tipDistance>body.tips[n].distance) body.tips[n]={distance:tipDistance,pos:out.toArray()};
    }
    const wet=body.cut&&Math.abs(s)<.18?.85+.15*(1-Math.abs(s)/.18):
      digit?bound(.22+tipDistance*34):bound(.35+.33*Math.sin(17*src.y+7*src.x+body.seed*36)-src.distanceTo(rest.spine_02)*.31);
    const val={i,p:out,s,wet,hero:body.hero&&/^(lowerarm|hand|index|middle|ring|pinky|thumb).*_l$/.test(n)};
    verts.set(i,val);return val;
  }
  function intersection(a,b) {
    const key=Math.min(a.i,b.i)+':'+Math.max(a.i,b.i);
    if(!cuts.has(key)) cuts.set(key,{i:key,p:a.p.clone().lerp(b.p,a.s/(a.s-b.s)),s:0,wet:1});
    return cuts.get(key);
  }
  function emit(poly,side,dst) {
    const ids=poly.map(e=>{
      const cache=caches[side], k=dst===hand?'h'+e.i:e.i;
      if(!cache.has(k)) cache.set(k,addVertex(dst,side?e.p.clone().applyMatrix4(pose.detached):e.p,part,e.wet,body));
      return cache.get(k);
    });
    for(let i=1;i+1<ids.length;i++) dst.idx.push(ids[0],ids[i],ids[i+1]);
  }
  for(let j=0;j<idx.length;j+=3) {
    const tri=[vertex(idx[j]),vertex(idx[j+1]),vertex(idx[j+2])];
    const dst=tri.filter(e=>e.hero).length>=2?hand:pile;
    if(tri.every(e=>e.s<=0)) emit(tri,0,dst);
    else if(tri.every(e=>e.s>0)) emit(tri,1,dst);
    else {
      const sides=[[],[]],rim=[];
      for(let k=0;k<3;k++) {
        const a=tri[k],b=tri[(k+1)%3],s=Number(a.s>0);
        sides[s].push(a);
        if(s!==Number(b.s>0)) {
          const e=intersection(a,b); sides[0].push(e);sides[1].push(e);rim[s]=e;
        }
      }
      emit(sides[0],0,dst);emit(sides[1],1,dst);
      edges.push(rim);
    }
  }
  if(edges.length) {
    const centre=v();
    for(const [a,b] of edges) centre.add(a.p).add(b.p);
    centre.divideScalar(edges.length*2);
    for(const side of [0,1]) {
      const cv=p=>addVertex(pile,side?p.clone().applyMatrix4(pose.detached):p,5,1,body);
      const c=cv(centre),ends=new Map();
      for(const pair of edges) {
        for(const e of pair) if(!ends.has(e.i)) ends.set(e.i,cv(e.p));
        pile.idx.push(c,ends.get(pair[1-side].i),ends.get(pair[side].i));
      }
    }
  }
}
for(const body of bodies) {
  const pose=palette(body);
  for(const key of body.garments) bakeGarment(body,key,pose);
  const point=n=>rest[n].clone().applyMatrix4(pose.bones[n]);
  if(body.hero) {
    const wrist=point('hand_l'),palm=wrist.clone().lerp(point('middle_01_l'),.6);
    heroAnchor={wrist:wrist.toArray(),palm:palm.toArray(),fingers:['thumb','index','middle','ring','pinky'].map(n=>body.tips[n+'_03_l'].pos),pool:HERO.pool};
  }
  if(body.clan<2 && (body.hero||masks.length<100 && body.seed<.69)) {
    const worn=!body.hero&&body.seed>.19;
    const p=rest.head.clone().add(v(0,.075,.092)).applyMatrix4(pose.bones.head);
    const q=worn?body.seg.head.q.clone():rot(up,range(-3,3)).multiply(rot(X,-1.37));
    if(!worn) {p.x+=.32;p.z+=.12;}
    if(body.hero){p.x=HERO.hand[0]+.24;p.z=HERO.hand[2]-.03;}
    masks.push({pos:p.toArray(),quat:q.toArray(),scale:range(.94,1.06),clan:body.clan?'ape':'dober',worn,buried:0});
  }
}
const top=new Map(),cell=(x,z)=>Math.floor(x*7)*1024+Math.floor(z*7);
const bounds=new T.Box3();
// Sample the final triangle canopy exactly at the footing and loose-mask coordinates.
const probes=[{x:ARIMA.x,z:ARIMA.z,y:-Infinity},...masks.map(m=>({x:m.pos[0],z:m.pos[2],y:-Infinity}))];
const bins=new Map();
for(const probe of probes) {
  const k=cell(probe.x,probe.z);
  if(!bins.has(k)) bins.set(k,[]);
  bins.get(k).push(probe);
}
function measure(dst) {
  const a=v(),b=v(),c=v(),n=v();
  for(let i=0;i<dst.p.length;i+=3) {
    a.fromArray(dst.p,i); bounds.expandByPoint(a);
    const k=cell(a.x,a.z);top.set(k,Math.max(top.get(k)??-Infinity,a.y));
  }
  for(let i=0;i<dst.idx.length;i+=3) {
    const [ia,ib,ic]=[dst.idx[i]*3,dst.idx[i+1]*3,dst.idx[i+2]*3];
    a.fromArray(dst.p,ia);b.fromArray(dst.p,ib).sub(a);c.fromArray(dst.p,ic).sub(a);n.crossVectors(b,c);
    const area=n.length();
    for(const j of [ia,ib,ic]) {dst.area[j/3]+=area;dst.n[j]+=n.x;dst.n[j+1]+=n.y;dst.n[j+2]+=n.z;}
    if(Math.abs(n.y)<1e-10) continue;
    for(let x=Math.floor((a.x+Math.min(0,b.x,c.x))*7);x<=Math.floor((a.x+Math.max(0,b.x,c.x))*7);x++)
      for(let z=Math.floor((a.z+Math.min(0,b.z,c.z))*7);z<=Math.floor((a.z+Math.max(0,b.z,c.z))*7);z++)
        for(const p of bins.get(x*1024+z)||[]) {
          const dx=p.x-a.x,dz=p.z-a.z;
          const u=(c.x*dz-c.z*dx)/n.y,w=(b.z*dx-b.x*dz)/n.y;
          if(u>=0&&w>=0&&u+w<=1) p.y=Math.max(p.y,a.y+u*b.y+w*c.y);
        }
  }
}
measure(pile);measure(hand);
if(!Number.isFinite(probes[0].y)) throw Error('Arima footing missed the mesh');
masks.forEach((m,i)=>{
  const h=probes[i+1].y;
  if(m.worn) m.buried=bound((h-m.pos[1])/.16);
  else m.pos[1]=Math.max(ground(m.pos[0],m.pos[2]),h)+.045;
});
heroAnchor.mask=masks[0].pos;
function pack(dst,file) {
  const attributes={},chunks=[];
  let offset=0;
  function write(key,array,itemSize,normalized=false) {
    const padding=(4-offset%4)%4;
    if(padding) {chunks.push(Buffer.alloc(padding));offset+=padding;}
    attributes[key]={byteOffset:offset,count:array.length/itemSize,itemSize,type:array.constructor.name,normalized};
    chunks.push(Buffer.from(array.buffer)); offset+=array.byteLength;
  }
  const normals=new Int16Array(dst.n.length),meta=new Uint16Array(dst.meta.length);
  const p=v(),n=v(),half=T.DataUtils.toHalfFloat;
  for(let i=0;i<dst.p.length/3;i++) {
    p.fromArray(dst.p,3*i);n.fromArray(dst.n,3*i);
    const curvature=1-n.length()/Math.max(1e-9,dst.area[i]);
    n.normalize();
    if(n.lengthSq()<.5) n.copy(up);
    if(!isOutsideSteel(p.x,p.z,0)||Math.hypot(p.x-POV_EYE[0],p.z-POV_EYE[2])<1.2) throw Error('Mesh enters steel or camera pocket');
    if(!Number.isFinite(p.x+p.y+p.z+n.x+n.y+n.z)||p.length()>24) throw Error('Invalid mesh coordinate');
    n.clone().multiplyScalar(32767).round().toArray(normals,3*i);
    const part=dst.meta[4*i],depth=top.get(cell(p.x,p.z))-p.y;
    const ao=part===5?.25:bound(.79+.21*n.y-depth*1.7,.1,1);
    meta.set([half(part),half(ao),half(bound(dst.meta[4*i+2]+.12*Math.max(0,-n.y))),half(part<2?bound(3.2*Math.sqrt(Math.max(0,curvature))):0)],4*i);
  }
  if(dst.idx.some(i=>!Number.isInteger(i)||i<0||i>=dst.p.length/3)) throw Error('Invalid triangle index');
  write('position',new Float32Array(dst.p),3);
  write('normal',normals,3,true);
  write('aMeta',meta,4);attributes.aMeta.encoding='float16';
  write('aExtra',Uint8Array.from(dst.extra,n=>Math.round(n*255)),4,true);
  write('index',new Uint32Array(dst.idx),1);
  fs.writeFileSync(new URL(file,output),Buffer.concat(chunks));
  return {file,byteLength:offset,attributes};
}
fs.mkdirSync(output,{recursive:true});
const files={pile:pack(pile,'ragdoll-pile.bin'),hand:pack(hand,'hero-hand.bin')};
const stats={bodies:bodies.length,severedLimbs:bodies.filter(b=>b.cut).length,totalTriangles:(pile.idx.length+hand.idx.length)/3,bounds:{min:bounds.min.toArray(),max:bounds.max.toArray()}};
const metadata={version:1,files,masks,arimaY:probes[0].y,heroAnchor,stats};
fs.writeFileSync(new URL('ragdoll-meta.json',output),JSON.stringify(metadata,null,2)+'\n');
console.log(JSON.stringify({...stats,arimaY:metadata.arimaY,heroAnchor,bytes:files.pile.byteLength,masks:masks.length}));
