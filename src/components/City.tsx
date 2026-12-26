import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { UttaraNetwork } from '../maps/types';
import { signalState, axisOf } from '../maps/signals';
import { mulberry32 } from '../maps/fallbackNetwork';
import TollGates from './TollGates';

function facadeTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d9cfbb'; g.fillRect(0, 0, 128, 256);
  const rnd = mulberry32(7);
  for (let y = 10; y < 246; y += 22) for (let x = 8; x < 118; x += 20) {
    const lit = rnd() < 0.18;
    g.fillStyle = lit ? '#ffd98a' : rnd() < 0.5 ? '#33414e' : '#46586a';
    g.fillRect(x, y, 12, 14);
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.strokeRect(x, y, 12, 14);
  }
  g.fillStyle = 'rgba(90,70,50,0.55)'; g.fillRect(0, 238, 128, 18);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const dummy = new THREE.Object3D();
function setInst(mesh: THREE.InstancedMesh | null, i: number, x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number) {
  if (!mesh) return;
  dummy.position.set(x, y, z); dummy.rotation.set(0, ry, 0); dummy.scale.set(sx, sy, sz);
  dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
}

export default function City({ network }: { network: UttaraNetwork }) {
  const roadRef = useRef<THREE.InstancedMesh>(null);
  const walkRef = useRef<THREE.InstancedMesh>(null);
  const dashRef = useRef<THREE.InstancedMesh>(null);
  const bldRef = useRef<THREE.InstancedMesh>(null);
  const roofRef = useRef<THREE.InstancedMesh>(null);
  const awnRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const lampHeadRef = useRef<THREE.InstancedMesh>(null);
  const sigPoleRef = useRef<THREE.InstancedMesh>(null);
  const sigBoxRef = useRef<THREE.InstancedMesh>(null);
  const pillarRef = useRef<THREE.InstancedMesh>(null);
  const postRef = useRef<THREE.InstancedMesh>(null);
  const lampR = useRef<THREE.InstancedMesh>(null);
  const lampY = useRef<THREE.InstancedMesh>(null);
  const lampG = useRef<THREE.InstancedMesh>(null);
  const sigTimer = useRef(0);

  const data = useMemo(() => {
    const flat = new THREE.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2);
    const rnd = mulberry32(99);
    const treePts: { x: number; z: number; s: number }[] = [];
    const lampPts: { x: number; z: number }[] = [];
    const dashPts: { x: number; z: number; ry: number; y?: number }[] = [];
    // widest road meeting at each node -> half-width defines the junction box we keep clear
    const nodeHalf = new Map<string, number>();
    for (const e of network.edges) {
      const hw = e.width / 2;
      nodeHalf.set(e.a, Math.max(nodeHalf.get(e.a) ?? 0, hw));
      nodeHalf.set(e.b, Math.max(nodeHalf.get(e.b) ?? 0, hw));
    }
    const nodeDeg = new Map<string, number>();
    for (const e of network.edges) {
      nodeDeg.set(e.a, (nodeDeg.get(e.a) ?? 0) + 1);
      nodeDeg.set(e.b, (nodeDeg.get(e.b) ?? 0) + 1);
    }
    // degree-2 nodes are plain bends along a road, not junctions: dashes/sidewalks flow through them
    const junctionInset = (nodeId: string, fallback: number) =>
      (nodeDeg.get(nodeId) ?? 0) >= 3 ? (nodeHalf.get(nodeId) ?? fallback / 2) + 1.6 : 1.5;
    for (const e of network.edges) {
      const dx = e.bx - e.ax, dz = e.bz - e.az;
      const len = Math.hypot(dx, dz); if (len < 1) continue;
      const ux = dx / len, uz = dz / len, rx = -uz, rz = ux;
      if (e.cls === 'deck' || e.cls === 'ramp') {
        // centre dashes ride on the deck surface; no trees/lamps on the bridge
        for (let d = 8; d < len - 6; d += 12) { // deck + ramp centre dashes ride the surface
          const t = d / len;
          dashPts.push({ x: e.ax + dx * t, z: e.az + dz * t, ry: Math.atan2(dx, dz), y: e.yA + (e.yB - e.yA) * t + 0.07 });
        }
        continue;
      }
      const off = e.width / 2 + 3.4;
      for (let d = 14; d < len - 10; d += 34) {
        const t = d / len;
        const treeSide = (Math.floor(d / 34) % 2 === 0 ? 1 : -1);
        if (rnd() > 0.45) treePts.push({ x: e.ax + dx * t + rx * off * treeSide, z: e.az + dz * t + rz * off * treeSide, s: 0.8 + rnd() * 0.6 });
      }
      if (e.avenue) for (let d = 20; d < len - 12; d += 46) {
        const t = d / len, side = Math.floor(d / 46) % 2 === 0 ? 1 : -1;
        lampPts.push({ x: e.ax + dx * t + rx * (e.width / 2 + 1.7) * side, z: e.az + dz * t + rz * (e.width / 2 + 1.7) * side });
      }
      { // centre-line dashes on ALL ground roads (avenues + branch/sector roads)
        const inA = junctionInset(e.a, e.width), inB = junctionInset(e.b, e.width);
        for (let d = 5; d < len - 4; d += 9) {
          if (d < inA + 3 || len - d < inB + 3) continue; // keep dashes out of junctions (no white bars)
          const t = d / len;
          dashPts.push({ x: e.ax + dx * t, z: e.az + dz * t, ry: Math.atan2(dx, dz) });
        }
      }
    }
    // ---- overbridge deck + ramps: merged ribbon geometry following edge heights ----
    const elevPos: number[] = [], elevIdx: number[] = [], railPos: number[] = [], railIdx: number[] = [];
    const steelPos: number[] = [], steelIdx: number[] = [];
    let vb = 0, rb = 0, sb = 0;
    const pushQuad = (arr: number[], idx: number[], base: number, pts: number[][]) => {
      for (const p of pts) arr.push(p[0], p[1], p[2]);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      return base + 4;
    };
    const pillarPts: { x: number; z: number; top: number }[] = [];
    const postPts: { x: number; z: number; y0: number; y1: number; ry: number }[] = [];
    const groundEdges = network.edges.filter((e) => e.cls === 'main' || e.cls === 'branch');
    const capNodes = new Map<string, { x: number; z: number; r: number }>();
    // merge node = touched by two or more of {ground road, deck, ramp}: railings
    // must stop short of these mouths instead of crossing the driving lane
    const nodeClasses = new Map<string, Set<string>>();
    for (const ge of network.edges) {
      const c = ge.cls === 'main' || ge.cls === 'branch' ? 'ground' : ge.cls;
      for (const nid of [ge.a, ge.b]) {
        if (!nodeClasses.has(nid)) nodeClasses.set(nid, new Set());
        nodeClasses.get(nid)!.add(c);
      }
    }
    const isMergeNode = (nid: string) => (nodeClasses.get(nid)?.size ?? 0) >= 2;
    // connector stubs: short elevated edges leaving a merge node that turn
    // sharply (>40 deg) into the next elevated edge (ramp tips welded to a
    // sideways deck vertex). Their parapets would stab across the deck
    // lane, so they get no railing at all (ribbon only, like a flare/opening).
    const stubEdges = new Set<any>();
    {
      const elevInc = new Map<string, { e: any; atA: boolean }[]>();
      for (const ge of network.edges) {
        if (ge.cls !== 'deck' && ge.cls !== 'ramp') continue;
        if (!elevInc.has(ge.a)) elevInc.set(ge.a, []);
        if (!elevInc.has(ge.b)) elevInc.set(ge.b, []);
        elevInc.get(ge.a)!.push({ e: ge, atA: true });
        elevInc.get(ge.b)!.push({ e: ge, atA: false });
      }
      const away = (e: any, atA: boolean): [number, number] => {
        const dx = e.bx - e.ax, dz = e.bz - e.az, L = Math.hypot(dx, dz) || 1;
        return atA ? [dx / L, dz / L] : [-dx / L, -dz / L];
      };
      for (const e of network.edges) {
        if (e.cls !== 'deck' && e.cls !== 'ramp') continue;
        if (Math.hypot(e.bx - e.ax, e.bz - e.az) >= 30) continue;
        for (const [mergeNode, farNode, atA] of [[e.a, e.b, true], [e.b, e.a, false]] as const) {
          if (!isMergeNode(mergeNode)) continue;
          const conts = (elevInc.get(farNode) ?? []).filter((c) => c.e !== e);
          if (!conts.length) { stubEdges.add(e); break; }
          const travel = away(e, atA);
          const aligned = conts.some((c) => {
            const out = away(c.e, c.atA);
            return travel[0] * out[0] + travel[1] * out[1] >= 0.766; // >40 deg turn
          });
          if (!aligned) { stubEdges.add(e); break; }
        }
      }
    }
    for (const e of network.edges) {
      if (e.cls !== 'deck' && e.cls !== 'ramp') continue;
      const dx = e.bx - e.ax, dz = e.bz - e.az;
      const len = Math.hypot(dx, dz); if (len < 0.5) continue;
      const ux = dx / len, uz = dz / len, rx = -uz, rz = ux, hw = e.width / 2;
      // ramps get a small run-out extension (slope extrapolated, clamped to
      // 0..6 m) so consecutive ramp quads overlap instead of leaving wedge
      // gaps at bends
      let ax2 = e.ax, az2 = e.az, ay2 = e.yA, bx2 = e.bx, bz2 = e.bz, by2 = e.yB;
      if (e.cls === 'ramp') {
        const ext = Math.min(3, len * 0.25), dy = (e.yB - e.yA) / len;
        ax2 -= ux * ext; az2 -= uz * ext; ay2 = Math.max(0, Math.min(6, e.yA - dy * ext));
        bx2 += ux * ext; bz2 += uz * ext; by2 = Math.max(0, Math.min(6, e.yB + dy * ext));
      }
      const AL = [ax2 + rx * hw, ay2, az2 + rz * hw], AR = [ax2 - rx * hw, ay2, az2 - rz * hw];
      const BL = [bx2 + rx * hw, by2, bz2 + rz * hw], BR = [bx2 - rx * hw, by2, bz2 - rz * hw];
      vb = pushQuad(elevPos, elevIdx, vb, [AL, AR, BR, BL]);
      { // edge beams under both sides (deck and airborne ramp parts)
        const bd = 0.55;
        vb = pushQuad(elevPos, elevIdx, vb, [AL, BL, [BL[0], BL[1] - bd, BL[2]], [AL[0], AL[1] - bd, AL[2]]]);
        vb = pushQuad(elevPos, elevIdx, vb, [AR, [AR[0], AR[1] - bd, AR[2]], [BR[0], BR[1] - bd, BR[2]], BR]);
      }
      // deck junction caps: flat discs at deck nodes fill the wedge gaps
      // where deck ribbons meet at bends/junctions
      if (e.cls === 'deck') {
        for (const [nid, x, z] of [[e.a, e.ax, e.az], [e.b, e.bx, e.bz]] as const) {
          const c = capNodes.get(nid) ?? { x, z, r: 0 };
          c.r = Math.max(c.r, hw + 0.15); capNodes.set(nid, c);
        }
      }
      // ---- concrete parapet + steel rail along both edges ----
      const oOut = hw - 0.10, oIn = hw - 0.45, oMid = hw - 0.275, pTop = 0.55, rTop = 0.98, rBot = 0.84;
      // rails stop short at merge mouths (ramp<->deck, ramp<->ground) so no
      // parapet crosses the lane; short stubs between two mouths get no rail
      let trimA = isMergeNode(e.a) ? Math.min(hw, len * 0.4) : 0;
      let trimB = isMergeNode(e.b) ? Math.min(hw, len * 0.4) : 0;
      if (e.cls === 'ramp') {
        // first stretch of the climb stays open: no railing until the road
        // has risen ~2 m off the ground (entry flare at the ramp foot)
        if (e.yA <= e.yB && e.yB > e.yA) trimA = Math.max(trimA, Math.min(len * 0.6, ((2 - e.yA) / (e.yB - e.yA)) * len));
        else if (e.yA > e.yB) trimB = Math.max(trimB, Math.min(len * 0.6, ((2 - e.yB) / (e.yA - e.yB)) * len));
      }
      const railLen = stubEdges.has(e) || (e.cls === 'ramp' && Math.max(e.yA, e.yB) < 2) ? 0 : len - trimA - trimB; // stubs/low ramp feet: ribbon only
      const rAx = e.ax + dx * (trimA / len), rAz = e.az + dz * (trimA / len), rAy = e.yA + (e.yB - e.yA) * (trimA / len);
      const rBx = e.ax + dx * ((len - trimB) / len), rBz = e.az + dz * ((len - trimB) / len), rBy = e.yA + (e.yB - e.yA) * ((len - trimB) / len);
      for (const side of [1, -1]) {
        if (railLen <= 3) break;
        const so = oOut * side, si = oIn * side;
        const AoB: number[] = [rAx + rx * so, rAy - 0.05, rAz + rz * so];
        const BoB: number[] = [rBx + rx * so, rBy - 0.05, rBz + rz * so];
        const AoT: number[] = [AoB[0], rAy + pTop, AoB[2]];
        const BoT: number[] = [BoB[0], rBy + pTop, BoB[2]];
        const AiB: number[] = [rAx + rx * si, rAy, rAz + rz * si];
        const BiB: number[] = [rBx + rx * si, rBy, rBz + rz * si];
        const AiT: number[] = [AiB[0], rAy + pTop, AiB[2]];
        const BiT: number[] = [BiB[0], rBy + pTop, BiB[2]];
        rb = pushQuad(railPos, railIdx, rb, [AoB, BoB, BoT, AoT]); // parapet outer face
        rb = pushQuad(railPos, railIdx, rb, [AoT, BoT, BiT, AiT]); // parapet top cap
        rb = pushQuad(railPos, railIdx, rb, [AiT, BiT, BiB, AiB]); // parapet inner face
        // steel top rail: outer face + top bar + inner face
        const AoR: number[] = [AoB[0], rAy + rTop, AoB[2]], BoR: number[] = [BoB[0], rBy + rTop, BoB[2]];
        const AiR: number[] = [AiB[0], rAy + rTop, AiB[2]], BiR: number[] = [BiB[0], rBy + rTop, BiB[2]];
        const AoRb: number[] = [AoB[0], rAy + rBot, AoB[2]], BoRb: number[] = [BoB[0], rBy + rBot, BoB[2]];
        const AiRb: number[] = [AiB[0], rAy + rBot, AiB[2]], BiRb: number[] = [BiB[0], rBy + rBot, BiB[2]];
        sb = pushQuad(steelPos, steelIdx, sb, [AoRb, BoRb, BoR, AoR]);
        sb = pushQuad(steelPos, steelIdx, sb, [AoR, BoR, BiR, AiR]);
        sb = pushQuad(steelPos, steelIdx, sb, [AiR, BiR, BiRb, AiRb]);
        // mid rail outer strip
        sb = pushQuad(steelPos, steelIdx, sb, [
          [AoB[0], rAy + 0.68, AoB[2]], [BoB[0], rBy + 0.68, BoB[2]],
          [BoB[0], rBy + 0.76, BoB[2]], [AoB[0], rAy + 0.76, AoB[2]],
        ]);
      }
      // railing posts every ~4 m (only where the road is actually raised)
      const ryE = Math.atan2(dx, dz);
      for (let d = Math.max(2, trimA + 1.5); railLen > 3 && d < len - trimB - 1; d += 4) {
        const t = d / len, y = e.yA + (e.yB - e.yA) * t;
        if (y < (e.cls === 'ramp' ? 2.0 : 0.8)) continue; // posts only once the climb is up
        for (const side of [1, -1]) {
          postPts.push({ x: e.ax + dx * t + rx * oMid * side, z: e.az + dz * t + rz * oMid * side, y0: y + pTop, y1: y + rTop, ry: ryE });
        }
      }
      const step = e.cls === 'deck' ? 20 : 16;
      for (let d = 9; d < len - 5; d += step) {
        const t = d / len, y = e.yA + (e.yB - e.yA) * t;
        if (y < 2.2) continue;
        const x = e.ax + dx * t, z = e.az + dz * t;
        let blocked = false; // keep pillars off the roads passing underneath
        for (const ge of groundEdges) {
          const gx = ge.bx - ge.ax, gz = ge.bz - ge.az;
          const gl2 = gx * gx + gz * gz || 1e-6;
          let tt = ((x - ge.ax) * gx + (z - ge.az) * gz) / gl2;
          tt = Math.max(0, Math.min(1, tt));
          if (Math.hypot(x - (ge.ax + gx * tt), z - (ge.az + gz * tt)) < ge.width / 2 + 2.2) { blocked = true; break; }
        }
        if (!blocked) pillarPts.push({ x, z, top: y - 0.55 });
      }
    }
    // deck node caps (flat discs 3 cm above the ribbons: fills bend/junction
    // wedge gaps without z-fighting the deck surface)
    for (const c of capNodes.values()) {
      const SEG = 12, cy = 6.03;
      const center = vb; elevPos.push(c.x, cy, c.z); vb++;
      const ringStart = vb;
      for (let i = 0; i < SEG; i++) { const a = (i / SEG) * Math.PI * 2; elevPos.push(c.x + Math.cos(a) * c.r, cy, c.z + Math.sin(a) * c.r); vb++; }
      for (let i = 0; i < SEG; i++) { const a = ringStart + i, b = ringStart + ((i + 1) % SEG); elevIdx.push(center, a, b); }
    }
    // end walls across dead-end deck termini (parapet + steel rail), matching
    // the sealed-end collision in PlayerCar
    {
      const degE = new Map<string, number>(); const sole = new Map<string, any>();
      const gTouchC = new Set<string>();
      for (const ge of groundEdges) { gTouchC.add(ge.a); gTouchC.add(ge.b); }
      for (const e of network.edges) {
        if (e.cls !== 'deck' && e.cls !== 'ramp') continue;
        degE.set(e.a, (degE.get(e.a) ?? 0) + 1); degE.set(e.b, (degE.get(e.b) ?? 0) + 1);
        sole.set(e.a, e); sole.set(e.b, e);
      }
      degE.forEach((d, nid) => {
        if (d !== 1 || gTouchC.has(nid)) return;
        const e = sole.get(nid); if (!e || e.cls !== 'deck') return;
        const atA = e.a === nid;
        const nx = atA ? e.ax : e.bx, nz = atA ? e.az : e.bz, ny = atA ? e.yA : e.yB;
        const dx = e.bx - e.ax, dz = e.bz - e.az; const L = Math.hypot(dx, dz) || 1;
        const ux = dx / L, uz = dz / L, rx2 = -uz, rz2 = ux, hw2 = e.width / 2 - 0.1;
        const out = atA ? -1 : 1;
        const px = nx + ux * 0.1 * out, pz = nz + uz * 0.1 * out;
        const L_B: number[] = [px + rx2 * hw2, ny - 0.05, pz + rz2 * hw2];
        const R_B: number[] = [px - rx2 * hw2, ny - 0.05, pz - rz2 * hw2];
        const L_T: number[] = [L_B[0], ny + 0.55, L_B[2]], R_T: number[] = [R_B[0], ny + 0.55, R_B[2]];
        const L_R: number[] = [L_B[0], ny + 0.98, L_B[2]], R_R: number[] = [R_B[0], ny + 0.98, R_B[2]];
        const L_Rb: number[] = [L_B[0], ny + 0.84, L_B[2]], R_Rb: number[] = [R_B[0], ny + 0.84, R_B[2]];
        const L_Ti: number[] = [L_B[0] - ux * out * 0.35, ny + 0.55, L_B[2] - uz * out * 0.35];
        const R_Ti: number[] = [R_B[0] - ux * out * 0.35, ny + 0.55, R_B[2] - uz * out * 0.35];
        rb = pushQuad(railPos, railIdx, rb, [L_B, R_B, R_T, L_T]);
        rb = pushQuad(railPos, railIdx, rb, [L_T, R_T, R_Ti, L_Ti]);
        sb = pushQuad(steelPos, steelIdx, sb, [L_Rb, R_Rb, R_R, L_R]);
        sb = pushQuad(steelPos, steelIdx, sb, [L_R, R_R, [R_Ti[0], ny + 0.98, R_Ti[2]], [L_Ti[0], ny + 0.98, L_Ti[2]]]);
      });
    }
    // ---- parapet corner fans: at elevated nodes, connect consecutive
    // incident edges' cross-sections with mitered corner surfaces on the
    // outside of bends (sectors < 180°) so the railing runs continuous
    // around corners/junctions instead of leaving scattered gaps ----
    {
      const inc = new Map<string, { e: any; atA: boolean }[]>();
      for (const e of network.edges) {
        if (e.cls !== 'deck' && e.cls !== 'ramp') continue;
        if (!inc.has(e.a)) inc.set(e.a, []);
        if (!inc.has(e.b)) inc.set(e.b, []);
        inc.get(e.a)!.push({ e, atA: true });
        inc.get(e.b)!.push({ e, atA: false });
      }
      const profAt = (e: any, atA: boolean, side: number) => {
        const dx = e.bx - e.ax, dz = e.bz - e.az, L = Math.hypot(dx, dz) || 1;
        const ux = dx / L, uz = dz / L, rx = -uz, rz = ux, hw = e.width / 2;
        const nx = atA ? e.ax : e.bx, nz = atA ? e.az : e.bz, ny = atA ? e.yA : e.yB;
        const so = (hw - 0.10) * side, si = (hw - 0.45) * side;
        const P = (off: number, h: number) => [nx + rx * off, ny + h, nz + rz * off];
        return {
          away: atA ? [-ux, -uz] : [ux, uz], perp: [rx, rz],
          oB: P(so, -0.05), oT: P(so, 0.55), iT: P(si, 0.55), iB: P(si, 0),
          sOB: P(so, 0.84), sOT: P(so, 0.98), sIT: P(si, 0.98), sIB: P(si, 0.84),
          mid: P((hw - 0.275) * side, 0),
        };
      };
      const miterPt = (pa: number[], da: number[], pb: number[], db: number[]) => {
        const den = da[0] * db[1] - da[1] * db[0];
        if (Math.abs(den) < 1e-6) return [(pa[0] + pb[0]) / 2, pa[1], (pa[2] + pb[2]) / 2];
        const t = ((pb[0] - pa[0]) * db[1] - (pb[2] - pa[2]) * db[0]) / den;
        return [pa[0] + da[0] * t, pa[1], pa[2] + da[1] * t];
      };
      inc.forEach((list, nid) => {
        if (list.length < 2 || isMergeNode(nid)) return; // merge mouths stay open: no fan across the lane
        const items = list.map(({ e, atA }) => {
          const p0 = profAt(e, atA, 1);
          return { e, atA, away: p0.away, perp: p0.perp, ang: Math.atan2(p0.away[1], p0.away[0]) };
        }).sort((a, b) => a.ang - b.ang);
        for (let i = 0; i < items.length; i++) {
          const A = items[i], B = items[(i + 1) % items.length];
          let gap = B.ang - A.ang;
          if (i === items.length - 1) gap += Math.PI * 2;
          if (gap < 0.1 || gap >= Math.PI) continue; // convex corners only
          const sideA = (A.perp[0] * B.away[0] + A.perp[1] * B.away[1]) >= 0 ? 1 : -1;
          const sideB = (B.perp[0] * A.away[0] + B.perp[1] * A.away[1]) >= 0 ? 1 : -1;
          const PA = profAt(A.e, A.atA, sideA), PB = profAt(B.e, B.atA, sideB);
          const M = (ka: number[], kb: number[]) => miterPt(ka, A.away, kb, B.away);
          const mOB = M(PA.oB, PB.oB), mOT = M(PA.oT, PB.oT), mIT = M(PA.iT, PB.iT), mIB = M(PA.iB, PB.iB);
          const mSOB = M(PA.sOB, PB.sOB), mSOT = M(PA.sOT, PB.sOT), mSIT = M(PA.sIT, PB.sIT), mSIB = M(PA.sIB, PB.sIB);
          rb = pushQuad(railPos, railIdx, rb, [PA.oB, mOB, mOT, PA.oT]);
          rb = pushQuad(railPos, railIdx, rb, [mOB, PB.oB, PB.oT, mOT]);
          rb = pushQuad(railPos, railIdx, rb, [PA.oT, mOT, mIT, PA.iT]);
          rb = pushQuad(railPos, railIdx, rb, [mOT, PB.oT, PB.iT, mIT]);
          rb = pushQuad(railPos, railIdx, rb, [PA.iT, mIT, mIB, PA.iB]);
          rb = pushQuad(railPos, railIdx, rb, [mIT, PB.iT, PB.iB, mIB]);
          sb = pushQuad(steelPos, steelIdx, sb, [PA.sOB, mSOB, mSOT, PA.sOT]);
          sb = pushQuad(steelPos, steelIdx, sb, [mSOB, PB.sOB, PB.sOT, mSOT]);
          sb = pushQuad(steelPos, steelIdx, sb, [PA.sOT, mSOT, mSIT, PA.sIT]);
          sb = pushQuad(steelPos, steelIdx, sb, [mSOT, PB.sOT, PB.sIT, mSIT]);
          sb = pushQuad(steelPos, steelIdx, sb, [PA.sIT, mSIT, mSIB, PA.sIB]);
          sb = pushQuad(steelPos, steelIdx, sb, [mSIT, PB.sIT, PB.sIB, mSIB]);
          const mm = M(PA.mid, PB.mid); // corner post on the miter point
          postPts.push({ x: mm[0], z: mm[2], y0: mm[1] + 0.55, y1: mm[1] + 0.98, ry: Math.atan2(A.away[0], A.away[1]) });
        }
      });
    }
    // dedupe railing posts closer than 2.4 m (per-edge spacing resets at
    // segment boundaries otherwise look scattered/clustered)
    const postGrid = new Map<string, { x: number; z: number }[]>();
    const keptPosts = postPts.filter((p) => {
      const gx = Math.floor(p.x / 3), gz = Math.floor(p.z / 3);
      for (let ix = gx - 1; ix <= gx + 1; ix++) for (let iz = gz - 1; iz <= gz + 1; iz++) {
        for (const q of postGrid.get(`${ix},${iz}`) ?? []) {
          if (Math.hypot(p.x - q.x, p.z - q.z) < 2.4) return false;
        }
      }
      const k = `${gx},${gz}`;
      if (!postGrid.has(k)) postGrid.set(k, []);
      postGrid.get(k)!.push({ x: p.x, z: p.z });
      return true;
    });
    const elevGeom = new THREE.BufferGeometry();
    elevGeom.setAttribute('position', new THREE.Float32BufferAttribute(elevPos, 3));
    elevGeom.setIndex(elevIdx);
    elevGeom.computeVertexNormals();
    const railGeom = new THREE.BufferGeometry();
    railGeom.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
    railGeom.setIndex(railIdx);
    railGeom.computeVertexNormals();
    const steelGeom = new THREE.BufferGeometry();
    steelGeom.setAttribute('position', new THREE.Float32BufferAttribute(steelPos, 3));
    steelGeom.setIndex(steelIdx);
    steelGeom.computeVertexNormals();

    // traffic-signal heads: two per signalized junction (NS-facing and EW-facing)
    const signals: { x: number; z: number; axis: 'NS' | 'EW' }[] = [];
    network.nodes.forEach((n) => {
      if (!n.signal) return;
      signals.push({ x: n.x + 9, z: n.z - 9, axis: 'NS' });
      signals.push({ x: n.x - 9, z: n.z + 9, axis: 'EW' });
    });
    return { flat, treePts, lampPts, dashPts, signals, junctionInset, elevGeom, railGeom, steelGeom, pillarPts, postPts: keptPosts };
  }, [network]);

  const facade = useMemo(() => facadeTexture(), []);

  useLayoutEffect(() => {
    network.edges.forEach((e, i) => {
      const dx = e.bx - e.ax, dz = e.bz - e.az;
      const len = Math.hypot(dx, dz); const ry = Math.atan2(dx, dz);
      const mx = (e.ax + e.bx) / 2, mz = (e.az + e.bz) / 2;
      if (e.cls === 'deck' || e.cls === 'ramp') {
        setInst(roadRef.current, i, mx, -5, mz, 0, 0.001, 0.001, 0.001);
        setInst(walkRef.current, i * 2, mx, -5, mz, 0, 0.001, 0.001, 0.001);
        setInst(walkRef.current, i * 2 + 1, mx, -5, mz, 0, 0.001, 0.001, 0.001);
        return;
      }
      setInst(roadRef.current, i, mx, 0.04 + (i % 7) * 0.0016, mz, ry, e.width, 1, len + e.width * 0.7);
      const ux = dx / (len || 1), uz = dz / (len || 1), rx = -uz, rz = ux;
      const wo = e.width / 2 + 1.15;
      // sidewalks stop at the junction box so they never cut across the crossing road
      const inA = data.junctionInset(e.a, e.width), inB = data.junctionInset(e.b, e.width);
      const walkLen = len - inA - inB;
      if (walkLen > 3) {
        const wcx = e.ax + ux * (inA + walkLen / 2), wcz = e.az + uz * (inA + walkLen / 2);
        setInst(walkRef.current, i * 2, wcx + rx * wo, 0.085 + (i % 3) * 0.008, wcz + rz * wo, ry, 2.3, 0.14, walkLen);
        setInst(walkRef.current, i * 2 + 1, wcx - rx * wo, 0.089 + (i % 2) * 0.008, wcz - rz * wo, ry, 2.3, 0.14, walkLen);
      } else {
        setInst(walkRef.current, i * 2, mx, -5, mz, 0, 0.001, 0.001, 0.001);
        setInst(walkRef.current, i * 2 + 1, mx, -5, mz, 0, 0.001, 0.001, 0.001);
      }
    });
    if (roadRef.current) roadRef.current.instanceMatrix.needsUpdate = true;
    if (walkRef.current) walkRef.current.instanceMatrix.needsUpdate = true;

    data.dashPts.forEach((d, i) => setInst(dashRef.current, i, d.x, d.y ?? 0.075, d.z, d.ry, 0.22, 1, 3.2));
    if (dashRef.current) dashRef.current.instanceMatrix.needsUpdate = true;

    const col = new THREE.Color();
    network.buildings.forEach((b, i) => {
      const ry = b.ry ?? 0;
      setInst(bldRef.current, i, b.x, b.h / 2, b.z, ry, b.w, b.h, b.d);
      col.set(b.color).lerp(new THREE.Color('#ffffff'), 0.45);
      bldRef.current?.setColorAt(i, col);
      setInst(roofRef.current, i, b.x, b.h + 0.15, b.z, ry, b.w + 0.4, 0.3, b.d + 0.4);
      setInst(awnRef.current, i, b.x + Math.sin(ry) * (b.d / 2 + 1.1), 2.6, b.z + Math.cos(ry) * (b.d / 2 + 1.1), ry, b.w * 0.82, 0.12, 2.2);
      col.set(['#c23b2a', '#1e7a34', '#2255a4', '#d8b93a', '#7a2a6d'][i % 5]);
      awnRef.current?.setColorAt(i, col);
    });
    if (bldRef.current) { bldRef.current.instanceMatrix.needsUpdate = true; if (bldRef.current.instanceColor) bldRef.current.instanceColor.needsUpdate = true; }
    if (roofRef.current) roofRef.current.instanceMatrix.needsUpdate = true;
    if (awnRef.current) { awnRef.current.instanceMatrix.needsUpdate = true; if (awnRef.current.instanceColor) awnRef.current.instanceColor.needsUpdate = true; }

    data.treePts.forEach((t, i) => {
      setInst(trunkRef.current, i, t.x, 1.1 * t.s, t.z, 0, t.s, t.s, t.s);
      setInst(canopyRef.current, i, t.x, 3.1 * t.s, t.z, i * 0.7, t.s * 1.7, t.s * 1.9, t.s * 1.7);
      col.set(i % 3 === 0 ? '#3d6b2f' : '#4d7d38').offsetHSL(0, 0, (i % 5) * 0.012);
      canopyRef.current?.setColorAt(i, col);
    });
    if (trunkRef.current) trunkRef.current.instanceMatrix.needsUpdate = true;
    if (canopyRef.current) { canopyRef.current.instanceMatrix.needsUpdate = true; if (canopyRef.current.instanceColor) canopyRef.current.instanceColor.needsUpdate = true; }

    data.lampPts.forEach((l, i) => {
      setInst(poleRef.current, i, l.x, 2.75, l.z, 0, 1, 1, 1);
      setInst(lampHeadRef.current, i, l.x, 5.5, l.z, 0, 1, 1, 1);
    });
    if (poleRef.current) poleRef.current.instanceMatrix.needsUpdate = true;
    if (lampHeadRef.current) lampHeadRef.current.instanceMatrix.needsUpdate = true;

    data.pillarPts.forEach((p, i) => {
      const h = p.top + 0.3; // pillar spans y=-0.3 .. top (underside of deck beam)
      setInst(pillarRef.current, i, p.x, (p.top - 0.3) / 2, p.z, 0, 1, h, 1);
    });
    if (pillarRef.current) pillarRef.current.instanceMatrix.needsUpdate = true;

    data.postPts.forEach((p, i) => {
      setInst(postRef.current, i, p.x, (p.y0 + p.y1) / 2, p.z, p.ry, 0.13, Math.max(0.05, p.y1 - p.y0), 0.13);
    });
    if (postRef.current) postRef.current.instanceMatrix.needsUpdate = true;

    data.signals.forEach((s, i) => {
      setInst(sigPoleRef.current, i, s.x, 2.1, s.z, 0, 1, 1, 1);
      setInst(sigBoxRef.current, i, s.x, 4.15, s.z, 0, 1, 1, 1);
      const offs = [[0, 0.34, 0.17], [0, 0, 0.17], [0, -0.34, 0.17]] as const;
      // lamps offset toward junction centre
      const lx = -Math.sign(s.x) * 0.0; void lx;
      setInst(lampR.current, i, s.x, 4.15 + offs[0][1], s.z + 0.17, 0, 1, 1, 1);
      setInst(lampY.current, i, s.x, 4.15 + offs[1][1], s.z + 0.17, 0, 1, 1, 1);
      setInst(lampG.current, i, s.x, 4.15 + offs[2][1], s.z + 0.17, 0, 1, 1, 1);
    });
    [sigPoleRef, sigBoxRef, lampR, lampY, lampG].forEach((r) => { if (r.current) r.current.instanceMatrix.needsUpdate = true; });
  }, [network, data]);

  useFrame((state, dt) => {
    sigTimer.current += dt;
    if (sigTimer.current < 0.25) return;
    sigTimer.current = 0;
    const t = state.clock.elapsedTime;
    const dim = new THREE.Color('#3a0d0d'), dimY = new THREE.Color('#3a3208'), dimG = new THREE.Color('#0d2b12');
    const onR = new THREE.Color('#ff2a1a'), onY = new THREE.Color('#ffb400'), onG = new THREE.Color('#23e05a');
    data.signals.forEach((s, i) => {
      const st = signalState(s.axis, t);
      lampR.current?.setColorAt(i, st === 'red' ? onR : dim);
      lampY.current?.setColorAt(i, st === 'yellow' ? onY : dimY);
      lampG.current?.setColorAt(i, st === 'green' ? onG : dimG);
    });
    [lampR, lampY, lampG].forEach((r) => { if (r.current?.instanceColor) r.current.instanceColor.needsUpdate = true; });
  });

  const b = network.bounds;
  const cw = b.maxX - b.minX + 260, cd = b.maxZ - b.minZ + 260;
  return (
    <group>
      {/* ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <planeGeometry args={[6000, 6000]} />
        <meshStandardMaterial color="#71806a" roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(b.minX + b.maxX) / 2, 0.005, (b.minZ + b.maxZ) / 2]} receiveShadow>
        <planeGeometry args={[cw, cd]} />
        <meshStandardMaterial color="#98957f" roughness={1} />
      </mesh>

      {/* roads (instanced) */}
      <instancedMesh key={`r${network.edges.length}`} ref={roadRef} args={[data.flat, undefined, network.edges.length]} receiveShadow>
        <meshStandardMaterial color="#33373c" roughness={0.95} />
      </instancedMesh>
      <instancedMesh key={`w${network.edges.length}`} ref={walkRef} args={[undefined, undefined, network.edges.length * 2]} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#b3ac9c" roughness={1} />
      </instancedMesh>
      <instancedMesh key={`d${data.dashPts.length}`} ref={dashRef} args={[data.flat, undefined, Math.max(1, data.dashPts.length)]}>
        <meshBasicMaterial color="#e8e4d2" />
      </instancedMesh>

      {/* overbridge deck + ramps (merged ribbons following edge heights) */}
      <mesh geometry={data.elevGeom} castShadow receiveShadow>
        <meshStandardMaterial color="#454b52" roughness={0.95} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={data.railGeom} castShadow receiveShadow>
        <meshStandardMaterial color="#99a1a6" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={data.steelGeom}>
        <meshStandardMaterial color="#c3ccd2" roughness={0.35} metalness={0.75} side={THREE.DoubleSide} />
      </mesh>
      <instancedMesh key={`post${data.postPts.length}`} ref={postRef} args={[undefined, undefined, Math.max(1, data.postPts.length)]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#aeb8bf" roughness={0.45} metalness={0.6} />
      </instancedMesh>
      <instancedMesh key={`pil${data.pillarPts.length}`} ref={pillarRef} args={[undefined, undefined, Math.max(1, data.pillarPts.length)]} castShadow>
        <cylinderGeometry args={[0.55, 0.72, 1, 10]} />
        <meshStandardMaterial color="#8f979e" roughness={0.9} />
      </instancedMesh>

      {/* toll plaza gates (gantry + sign + booth + animated barrier) */}
      <TollGates tolls={network.tolls} />

      {/* buildings + roofs + shop awnings */}
      <instancedMesh key={`b${network.buildings.length}`} ref={bldRef} args={[undefined, undefined, network.buildings.length]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial map={facade} roughness={0.85} />
      </instancedMesh>
      <instancedMesh key={`ro${network.buildings.length}`} ref={roofRef} args={[undefined, undefined, network.buildings.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#6d675c" roughness={1} />
      </instancedMesh>
      <instancedMesh key={`aw${network.buildings.length}`} ref={awnRef} args={[undefined, undefined, network.buildings.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>

      {/* trees */}
      <instancedMesh key={`t${data.treePts.length}`} ref={trunkRef} args={[undefined, undefined, Math.max(1, data.treePts.length)]} castShadow>
        <cylinderGeometry args={[0.13, 0.2, 2.2, 6]} />
        <meshStandardMaterial color="#6b4a2f" roughness={1} />
      </instancedMesh>
      <instancedMesh key={`c${data.treePts.length}`} ref={canopyRef} args={[undefined, undefined, Math.max(1, data.treePts.length)]} castShadow>
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial roughness={1} flatShading />
      </instancedMesh>

      {/* street lights */}
      <instancedMesh key={`p${data.lampPts.length}`} ref={poleRef} args={[undefined, undefined, Math.max(1, data.lampPts.length)]}>
        <cylinderGeometry args={[0.07, 0.1, 5.5, 6]} />
        <meshStandardMaterial color="#3c4147" metalness={0.6} roughness={0.5} />
      </instancedMesh>
      <instancedMesh key={`lh${data.lampPts.length}`} ref={lampHeadRef} args={[undefined, undefined, Math.max(1, data.lampPts.length)]}>
        <sphereGeometry args={[0.17, 8, 6]} />
        <meshBasicMaterial color="#ffeeb0" />
      </instancedMesh>

      {/* traffic signals */}
      <instancedMesh key={`sp${data.signals.length}`} ref={sigPoleRef} args={[undefined, undefined, Math.max(1, data.signals.length)]}>
        <cylinderGeometry args={[0.09, 0.12, 4.2, 8]} />
        <meshStandardMaterial color="#22252a" metalness={0.6} roughness={0.45} />
      </instancedMesh>
      <instancedMesh key={`sb${data.signals.length}`} ref={sigBoxRef} args={[undefined, undefined, Math.max(1, data.signals.length)]}>
        <boxGeometry args={[0.42, 1.15, 0.3]} />
        <meshStandardMaterial color="#16181c" roughness={0.6} />
      </instancedMesh>
      {([lampR, lampY, lampG] as const).map((r, k) => (
        <instancedMesh key={`sl${k}${data.signals.length}`} ref={r} args={[undefined, undefined, Math.max(1, data.signals.length)]}>
          <sphereGeometry args={[0.11, 8, 8]} />
          <meshBasicMaterial color="#ffffff" />
        </instancedMesh>
      ))}

      {/* landmarks: small mosque with minaret near Sector 13 + water tower */}
      <group position={[260, 0, 300]}>
        <mesh position={[0, 5, 0]} castShadow><boxGeometry args={[22, 10, 16]} /><meshStandardMaterial color="#dfe6da" roughness={0.8} /></mesh>
        <mesh position={[0, 11.5, 0]}><sphereGeometry args={[7, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#1e7a34" roughness={0.5} /></mesh>
        <mesh position={[14, 11, 0]} castShadow><cylinderGeometry args={[1.1, 1.5, 22, 10]} /><meshStandardMaterial color="#dfe6da" /></mesh>
        <mesh position={[14, 23, 0]}><coneGeometry args={[2, 4, 10]} /><meshStandardMaterial color="#1e7a34" /></mesh>
      </group>
      <group position={[-1600, 0, -1200]}>
        <mesh position={[0, 12, 0]} castShadow><cylinderGeometry args={[0.9, 1.2, 24, 8]} /><meshStandardMaterial color="#8b9299" metalness={0.5} /></mesh>
        <mesh position={[0, 27, 0]} castShadow><cylinderGeometry args={[6, 6, 6, 14]} /><meshStandardMaterial color="#a7b0b4" metalness={0.4} roughness={0.6} /></mesh>
      </group>
    </group>
  );
}
export { axisOf };
