// Authored in millimetres around the head pivot. The builder converts to metres.
import * as THREE from 'three';

export type ClanMaskId = 'dober' | 'ape';
type Point = [number, number, number];
type Meta = [number, number, number, number];
type Row = [number, number, number, number]; // height, half width, face depth, rear depth
type Section = [number, number, number, number, number]; // centre and two radii
const tau = Math.PI * 2;
const mix = THREE.MathUtils.lerp;

class Sculpt {
  positions: number[] = [];
  meta: number[] = [];
  indices: number[] = [];

  vertex(p: Point, m: Meta) {
    this.positions.push(...p.map(v => v * .001));
    this.meta.push(...m);
    return this.positions.length / 3 - 1;
  }

  // Loops run counterclockwise viewed from outside the final cap.
  loft(rings: number[][]) {
    for (let r = 1; r < rings.length; r++) {
      const a = rings[r - 1], b = rings[r];
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length;
        this.indices.push(a[i], a[j], b[i], a[j], b[j], b[i]);
      }
    }
  }

  cap(ring: number[], point: Point, meta: Meta, reverse = false) {
    const c = this.vertex(point, meta);
    ring.forEach((v, i) => {
      const w = ring[(i + 1) % ring.length];
      this.indices.push(c, reverse ? w : v, reverse ? v : w);
    });
  }

  finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('aMeta', new THREE.Float32BufferAttribute(this.meta, 4));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

function sculpt(id: ClanMaskId) {
  const s = new Sculpt(), ape = id === 'ape', shell = ape ? 1 : 0;
  const rows: Row[] = ape ? [
    [-118,21,63,-8],[-108,44,70,-27],[-87,64,73,-40],[-56,77,70,-53],
    [-23,85,68,-61],[12,89,70,-65],[45,87,73,-66],[77,83,82,-63],
    [101,77,77,-56],[121,65,65,-48],[135,48,51,-33],[143,27,32,-18],[146,9,16,-3],
  ] : [
    [-108,22,74,-4],[-94,44,82,-26],[-65,62,81,-45],[-32,74,82,-55],
    [-4,81,79,-61],[26,84,77,-64],[58,82,80,-60],[85,74,80,-55],
    [105,61,70,-47],[119,43,55,-34],[126,24,37,-17],[128,9,19,-2],
  ];
  const circle = (n: number, fn: (angle: number, i: number) => number) =>
    Array.from({length:n}, (_,i) => fn(tau*i/n,i));
  const capRows = rows.map(([y,w,f,b]) => circle(28, a =>
    s.vertex([w*Math.sin(a),y,(f+b)/2+(f-b)/2*Math.cos(a)], [shell,.73+.18*Math.cos(a),0,.16])));
  s.loft(capRows);
  for (const i of [0,rows.length-1]) {
    const [y,,f,b] = rows[i];
    s.cap(capRows[i],[0,y,(f+b)/2],[shell,.6,0,.2],i===0);
  }
  function face(x:number,y:number) {
    const i = Math.max(1, rows.findIndex(r=>r[0]>=y));
    const a=rows[i-1], b=rows[i], t=THREE.MathUtils.clamp((y-a[0])/(b[0]-a[0]),0,1);
    const w=mix(a[1],b[1],t), front=mix(a[2],b[2],t), back=mix(a[3],b[3],t);
    return (front+back)/2+(front-back)/2*Math.sqrt(Math.max(0,1-(x/w)**2));
  }

  // Relief built from closed planar outlines. Each successive rim can sink
  // into the preceding one, allowing a real lip and recessed black lining.
  type Rim = [number,number,number,number,number,number]; // scale, depth, part, AO, blood, fold
  function relief(outline: number[][], cx:number,cy:number, surface:(x:number,y:number)=>number,
      rims:Rim[], side=1) {
    const rings=rims.map(([scale,d,p,ao,blood,fold])=>{
      const loop=outline.map(([dx,dy])=>{
        const x=side*(cx+dx*scale), y=cy+dy*scale;
        return s.vertex([x,y,surface(x,y)+d],[p,ao,blood,fold]);
      });
      return side<0 ? loop.reverse() : loop;
    });
    s.loft(rings);
    const [,d,p,ao,bl,f]=rims[rims.length-1];
    s.cap(rings[rings.length-1],[cx*side,cy,surface(cx*side,cy)+d],[p,ao,bl,f]);
  }
  // A tapered ridge swept along its hand-placed centreline in the face plane.
  function ridge(path:Section[],side:number,part:number,blood=0,n=8) {
    const loops=path.map(([px,y,z,w,h],i)=>{
      const prev=path[Math.max(0,i-1)],next=path[Math.min(path.length-1,i+1)];
      const dx=side*(next[0]-prev[0]),dy=next[1]-prev[1],len=Math.hypot(dx,dy);
      return circle(n,a=>s.vertex([side*px-dy/len*w*Math.cos(a),y+dx/len*w*Math.cos(a),
        z+h*Math.sin(a)],[part,.54+.43*Math.sin(a),blood,Math.max(.15,Math.sin(a))]));
    });
    s.loft(loops);
    for(const i of [0,path.length-1]) {
      const [x,y,z]=path[i];
      s.cap(loops[i],[side*x,y,z],[part,.55,blood,.6],i===0);
    }
  }
  const eye=[[-26,-5],[-16,-10],[0,-11],[17,-6],[25,4],[16,11],[4,12],[-11,8]];
  for(const side of [-1,1]) {
    relief(eye,ape?39:40,ape?34:30,face,[
      [1.27,0,shell,.58,0,.24],[1.12,8,shell,.9,0,.92],[.91,10,shell,.48,0,.78],
      [.83,4,2,.12,0,.55],[.66,2,2,.03,0,.1]],side);
    const brow:Section[]=ape ? [[2,36,76,4,5],[14,46,81,14,17],[32,56,77,16,19],
      [49,62,71,12,15],[64,61,57,8,11],[76,48,43,2,4]] :
      [[6,32,80,2,4],[18,49,83,8,9],[36,59,77,10,10],[55,69,62,7,7],[72,78,37,1,2]];
    ridge(brow,side,shell);
    ridge(ape?[[21,14,77,2,3],[40,10,68,10,14],[58,16,58,14,17],[74,26,42,10,13],[84,35,27,1,2]]:
      [[18,0,87,2,3],[36,2,81,6,7],[55,8,66,9,10],[71,21,49,8,8],[80,29,28,1,2]],side,shell);
  }
  const oval=Array.from({length:16},(_,i)=>[Math.cos(tau*i/16),Math.sin(tau*i/16)]);
  if(!ape) {
    // A cupped triangular ear: even the back follows the swept tip.
    for(const side of [-1,1]) {
      const outline=[[-19,-56],[2,-63],[18,-52],[24,-30],[23,0],[18,35],[13,66],
        [10,88],[7,91],[3,76],[-4,46],[-13,13],[-20,-23]];
      const base=(x:number,y:number)=>9-(y-150)*.29-(Math.abs(x)-53)*.35;
      relief(outline,54,155,base,[[.78,-21,0,.5,0,.3],[1,-8,0,.8,0,.65],
        [1,0,0,.94,0,1],[.86,4,0,.73,0,1],[.65,-5,0,.15,0,.4],[.32,-12,0,.15,0,.15]],side);
      const back=outline.map(([dx,dy])=>{
        const x=side*(54+dx*.78),y=155+dy*.78;
        return s.vertex([x,y,base(x,y)-21],[0,.6,0,.4]);
      });
      s.cap(back,[side*54,155,base(side*54,155)-28],[0,.7,0,.6],side>0);
    }
    // Transverse sections narrow into the nose pad, with a peaked dorsal seam.
    function muzzle(sections:Section[],part:number) {
      const loops=sections.map(([z,y,w,top,lower])=>circle(16,a=>{
        const sn=Math.sin(a),cs=Math.cos(a);
        return s.vertex([w*Math.sign(cs)*Math.abs(cs)**.78,y+(sn>0?top:lower)*Math.sign(sn)*Math.abs(sn)**.82,z],
          [part,.48+.46*(sn+1)/2,z>148?.24:0,sn>.98?.95:.34]);
      }));
      s.loft(loops);
      const [z,y]=sections[sections.length-1];
      s.cap(loops[loops.length-1],[0,y,z+1],[part,.65,.18,.75]);
    }
    muzzle([[17,-43,36,36,33],[48,-50,56,62,47],[81,-43,48,67,50],[109,-46,38,43,43],[135,-48,30,27,32],[149,-49,25,18,23]],0);
    muzzle([[37,-75,31,12,14],[80,-82,41,19,18],[113,-81,31,12,20],[138,-76,23,6,16],[147,-73,18,4,9]],0);
    muzzle([[139,-40,24,13,12],[152,-43,26,12,14],[160,-44,21,9,10]],0);
    for(const side of [-1,1]) {
      relief(oval.map(([x,y])=>[x*6,y*4+x*2]),13,-45,()=>161,[[1.2,0,0,.8,.15,.9],[1,1.2,0,.5,0,.8],[.77,.5,2,.05,0,.2]],side);
      ridge([[13,24,80,1,2],[12,3,103,2,2],[13,-17,127,2,2],[17,-29,144,1,1]],side,0);
      // Short transverse stitch impressions follow the bridge seam.
      for(let i=0;i<7;i++) {
        const t=i/7, x=12+3*t, y=3-29*t, z=104+37*t;
        ridge([[x-1,y+.6,z,.35,.5],[x,y,z+.7,.55,.6],[x+1.4,y-.4,z,.35,.5]],side,0,.14,5);
      }
      const band:Section[]=[[59,-22,60,3,2],[72,-13,43,4,3],[81,-6,17,4,3],[82,-4,-8,4,3],[74,-2,-33,4,3],[53,0,-51,4,3],[24,1,-60,4,3],[0,1,-62,4,3]];
      ridge(band,side,0);
      ridge([[79,-11,26,1,2],[80,-8,24,5,4],[82,-1,20,5,4],[83,2,18,1,2]],side,3);
    }
  } else {
    // Bow the entire dental arcade back toward the hinges of the jaw.
    const arcade=(x:number,y:number)=>113-.013*x*x-.003*(y+60)**2;
    const mouth=[[-56,5],[-51,-14],[-40,-31],[-25,-41],[0,-44],[25,-41],[40,-31],[51,-14],
      [56,5],[51,20],[40,28],[22,32],[0,30],[-22,32],[-40,28],[-51,20]];
    // Carry the maxilla and chin out from the head under the turned lip.
    // The outer loop sits inside the cranium even beside the mouth corners.
    relief(mouth,0,-64,arcade,[[1.37,-64,1,.53,0,.15],[1.33,-33,1,.72,.08,.31],
      [1.20,-11,1,.83,.1,.54],[1.02,-13,1,.57,0,.28]]);
    relief(mouth,0,-64,arcade,[[1.22,-9,1,.58,.16,.25],[1.12,3,1,.88,.3,.88],
      [1,5,1,.47,.48,.92],[.94,0,2,.1,.17,.45],[.82,-10,2,.02,0,.1]]);
    for(const side of [-1,1]) {
      ridge([[15,16,87,2,4],[26,9,91,7,8],[37,-6,86,6,9],[49,-19,80,6,8],[58,-39,70,4,6],[57,-57,68,1,2]],side,1,.12);
      ridge([[5,54,85,1,2],[12,66,86,4,5],[24,74,82,3,4],[39,84,71,1,2]],side,1);
      ridge([[54,79,61,1,2],[60,85,56,1,2],[59,89,55,1,2],[66,96,48,.5,1]],side,1,.45,5);
    }
    const upperLip=[[-48,-6],[-38,-14],[-18,-12],[0,-13],[18,-12],[38,-14],[48,-6],
      [39,7],[23,18],[0,22],[-23,18],[-39,7]];
    relief(upperLip,0,-20,(x,y)=>102-.011*x*x-.17*y,
      [[1.19,-36,1,.49,0,.19],[1.04,-2,1,.79,.12,.48],[.79,2,1,.86,0,.45]]);
    const nose=[[-33,0],[-29,-10],[-15,-12],[0,-19],[15,-12],[29,-10],[33,0],[25,10],[12,9],[0,20],[-12,9],[-25,10]];
    const nosePlane=(x:number,y:number)=>99-.011*x*x-.15*y;
    relief(nose,0,4,nosePlane,[[1.45,-40,1,.52,0,.21],[1.26,-11,1,.7,0,.4],[1,6,1,.85,.1,.83],[.72,12,1,.95,0,.7]]);
    for(const side of [-1,1]) {
      relief(oval.map(([x,y])=>[9*x,5*y+4*x]),17,3,nosePlane,[[1.3,11,1,.88,0,.9],[1,14,1,.6,.2,.9],[.8,13,2,.04,0,.35]],side);
      for(const upper of [true,false]) {
        for(const [offset,width,height] of [[5,5.2,11],[15,5.1,12],[25,4.8,11],[36,6,upper?29:21],[45,3.8,8]]) {
          const x=side*offset, y=upper?-31-offset*.15:-108+offset*offset*.009;
          const sign=upper?-1:1,z=arcade(x,y)+3;
          const fang=offset===36;
          const sections=[[0,.78],[.18,1],[.55,.82],[.84,fang?.42:.78],[1,fang?.06:.53]];
          const loops=sections.map(([t,r])=>circle(7,a=>s.vertex([
            x+side*(fang?3:0)*t*t+width*r*Math.cos(a),y+sign*height*t,
            z+3*Math.sin(Math.PI*t)-2*t*t-sign*width*.83*r*Math.sin(a)],
            [3,.48+.48*Math.sin(Math.PI*t),.32*(1-t)**3,.68])));
          s.loft(loops);
          const end=loops[loops.length-1];
          s.cap(end,[x+side*(fang?3:0),y+sign*(height+.4),z-2],[3,.84,0,.8]);
        }
      }
    }
  }
  return s.finish();
}

export function createClanMaskGeometriesV2(): Record<ClanMaskId, THREE.BufferGeometry> {
  return {dober:sculpt('dober'),ape:sculpt('ape')};
}
