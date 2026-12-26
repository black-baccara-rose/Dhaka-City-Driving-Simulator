import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { UttaraNetwork } from '../maps/types';
import { playerRef, trafficDots, policeDots } from '../systems/playerRef';
import { input } from '../systems/input';
import { sound } from '../systems/sound';
import { useGameStore } from '../stores/useGameStore';
import { SPAWN as SPAWN_POS } from '../utils/geo';
import { groundHeightAt } from '../utils/groundHeight';
import { createSedanGeometries, Sedan, DetailedWheel, makeClusterTexture, makeTouchscreenTexture, makeLogoTexture } from './carModel';
import { getFuelStations } from '../components/fuelStationData';

const SPAWN = new THREE.Vector3(SPAWN_POS.x, 0, SPAWN_POS.z);
const MAX_SPEED = 33.4, MAX_REVERSE = 11, WHEELBASE = 2.7; // 33.4 m/s = 120 km/h top speed
// 4-speed gearbox: each gear has its own speed ceiling and acceleration strength.
const GEAR_MAX = [11.5, 20.0, 27.8, 33.4]; // m/s ceilings ≈ 41 / 72 / 100 / 120 km/h
const GEAR_ACCEL = [16.5, 13.0, 10.2, 8.0]; // m/s² at low revs in each gear (× damage factor)

export default function PlayerCar({ network }: { network: UttaraNetwork }) {
  const group = useRef<THREE.Group>(null!);
  const body = useRef<THREE.Group>(null!);
  const spinRefs = useRef<any[]>([]);
  const steerRefs = useRef<any[]>([]);
  const brakeMat = useRef<THREE.MeshStandardMaterial>(null!);
  const camTarget = useRef(new THREE.Vector3(0, 1.5, 30));
  const lookTarget = useRef(new THREE.Vector3(0, 1.2, 0));
  const wheelSpin = useRef(0);
  const steeringWheelRef = useRef<THREE.Group>(null!);
  const fpsAcc = useRef({ frames: 0, time: 0 });
  const crashCooldown = useRef(0);
  const wasEngineOn = useRef(true);
  const prevGroundY = useRef(0);
  const tollCooldown = useRef(0);
  const tollTarget = useRef<{ x: number; z: number } | null>(null); // gate the car is stopping at
  const slopeSmooth = useRef(0); // smoothed road slope under the car (rad, + = climbing)
  const { camera } = useThree();
  const color = useGameStore((s) => s.carColor);
  const geometries = useMemo(() => createSedanGeometries(), []);
  const clusterTex = useMemo(() => makeClusterTexture(), []);
  const screenTex = useMemo(() => makeTouchscreenTexture(), []);
  const logoTex = useMemo(() => makeLogoTexture(), []);
  const fuelStations = useMemo(() => getFuelStations(network), [network]);
  // elevated edges + node info for parapet-rail collision on the overbridge
  const elev = useMemo(() => {
    const list = network.edges
      .filter((e) => e.cls === 'deck' || e.cls === 'ramp')
      .map((e) => {
        const dx = e.bx - e.ax, dz = e.bz - e.az, len = Math.hypot(dx, dz);
        return { e, dx, dz, len, len2: dx * dx + dz * dz || 1e-6, hw: e.width / 2 };
      })
      .filter((x) => x.len > 0.5);
    const nodes = new Map<string, { x: number; z: number; limit: number; deg: number; sealed: boolean }>();
    for (const { e, hw } of list) {
      for (const [nid, x, z] of [[e.a, e.ax, e.az], [e.b, e.bx, e.bz]] as const) {
        const nn = network.nodes.get(nid);
        const n = nodes.get(nid) ?? { x: nn?.x ?? x, z: nn?.z ?? z, limit: 0, deg: 0, sealed: false };
        n.limit = Math.max(n.limit, hw - 1.35); n.deg++; nodes.set(nid, n);
      }
    }
    // sealed = dead-end deck terminus (no ramp/ground continuation): the
    // railing gets a wall across the end so the car can't drive off into air
    const groundTouchN = new Set<string>();
    for (const e of network.edges) if (e.cls === 'main' || e.cls === 'branch') { groundTouchN.add(e.a); groundTouchN.add(e.b); }
    nodes.forEach((n, nid) => { if (n.deg === 1 && !groundTouchN.has(nid)) n.sealed = true; });
    return { list, nodes };
  }, [network]);
  const smokeRefs = useRef<(THREE.Sprite | null)[]>([]);
  const smokeState = useRef(Array.from({ length: 18 }, () => ({ age: Math.random() * 1.6, life: 1 + Math.random() * 0.9, vx: 0, vy: 0, vz: 0 })));
  const smokeTex = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.38)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const store = useGameStore.getState();
    const playing = store.screen === 'playing';
    const p = playerRef;
    const dmgNorm = store.damageEnabled ? Math.min(1, p.damage / 100) : 0;

    if (p.resetRequested) {
      p.resetRequested = false;
      p.pos.copy(SPAWN); p.heading = SPAWN_POS.heading; p.speed = 0; p.steer = 0; p.fuel = 100; p.damage = 0; p.refuelling = false; p.towed = false; p.gear = 1; p.rpm = 0.08; p.tollTimer = 0; prevGroundY.current = 0; slopeSmooth.current = 0; tollTarget.current = null;
    }

    let accelIn = playing && !p.towed && input.accel();
    let brakeIn = playing && !p.towed && input.brake();
    let leftIn = playing && !p.towed && input.left();
    let rightIn = playing && !p.towed && input.right();
    let hand = playing && !p.towed && input.handbrake();
    // toll plaza: controls frozen while the barrier countdown runs
    if (playing && p.tollTimer > 0) { p.tollTimer -= dt; accelIn = brakeIn = leftIn = rightIn = hand = false; }
    p.throttle = accelIn ? 1 : 0;
    p.braking = brakeIn || hand;

    // --- steering (speed-sensitive) ---
    const steerInput = (rightIn ? 1 : 0) - (leftIn ? 1 : 0); // + = right
    const maxSteer = 0.62 / (1 + Math.abs(p.speed) * 0.045);
    const targetSteer = steerInput * maxSteer;
    p.steer += (targetSteer - p.steer) * Math.min(1, dt * (steerInput !== 0 ? 9 : 7));

    // --- gear shifts requested by the driver (E/Q keys, mouse wheel, touch buttons) ---
    if (p.gearShiftRequest !== 0) {
      const dir = Math.sign(p.gearShiftRequest);
      p.gearShiftRequest = 0;
      if (playing && !p.towed) {
        const ng = THREE.MathUtils.clamp(p.gear + dir, 1, 4);
        if (ng !== p.gear) {
          p.gear = ng;
          sound.shift(1);
          if (store.transmission === 'auto') store.set({ transmission: 'manual' }); // take over manually
        }
      }
    }

    // --- longitudinal dynamics (4-speed gearbox) ---
    const wrecked = store.damageEnabled && p.damage >= 100;
    const engineOn = p.fuel > 0 && !wrecked;
    if (wasEngineOn.current && !engineOn && playing && !p.towed) sound.engineStall(); // tank dry (or wrecked at 100% damage) -> engine dies
    wasEngineOn.current = engineOn;
    // automatic gearbox: up-shift near the redline, down-shift as speed falls
    if (store.transmission === 'auto' && !p.towed) {
      if (p.gear < 4 && p.speed > GEAR_MAX[p.gear - 1] * 0.93) { p.gear++; sound.shift(1); }
      else if (p.gear > 1 && (p.speed < GEAR_MAX[p.gear - 2] * 0.5 || Math.abs(p.speed) < 0.6)) {
        p.gear = Math.max(1, p.gear - 1); sound.shift(0.45);
      }
    }
    const gearMax = GEAR_MAX[p.gear - 1];
    const gearRatioNow = THREE.MathUtils.clamp(p.speed / gearMax, 0, 1.2); // 1.0 = at this gear's ceiling
    const rpmRaw = p.speed < -0.35
      ? 0.15 + 0.7 * Math.min(1, Math.abs(p.speed) / MAX_REVERSE)
      : 0.08 + 0.92 * Math.pow(Math.min(1, Math.max(0, gearRatioNow)), 1.15);
    if (accelIn && engineOn) {
      if (p.speed >= 0) {
        if (p.speed >= gearMax * 0.995) {
          p.speed -= 2.4 * dt; // rev limiter / fuel cut at this gear's ceiling
        } else {
          let torque = GEAR_ACCEL[p.gear - 1] * (1 - 0.62 * Math.pow(Math.min(1, gearRatioNow), 2)) * (1 - dmgNorm * 0.55);
          if (gearRatioNow < 0.35 && p.gear > 1) torque *= 0.45 + 0.55 * (gearRatioNow / 0.35); // bogging down in too-tall gear
          p.speed += torque * dt;
        }
      } else {
        p.speed += Math.min(9 * dt, -p.speed); // throttle brakes a backward roll, then drives forward
      }
      p.fuel = Math.max(0, p.fuel - dt * (0.38 + rpmRaw * 0.5)); // higher revs burn more fuel
    }
    if (brakeIn) {
      if (p.speed > 0.4) { p.speed -= 19 * dt; if (p.fuel > 0) p.fuel = Math.max(0, p.fuel - dt * 0.15); }
      else if (engineOn) { p.speed -= 6.5 * (1 - dmgNorm * 0.4) * (1 - Math.abs(p.speed) / MAX_REVERSE) * dt; }
    }
    if (hand) {
      const dec = 13 * dt;
      p.speed = Math.abs(p.speed) <= dec ? 0 : p.speed - Math.sign(p.speed) * dec;
    }
    if (p.tollTimer > 0) { // held at the toll barrier: roll to a stop AT the gate
      const tg = tollTarget.current;
      let usedProfile = false;
      if (tg) {
        // stop on ALONG-TRACK distance so the gate catches the car wherever
        // in the lane it is (not just near the centreline)
        const along = (tg.x - p.pos.x) * Math.sin(p.heading) + (tg.z - p.pos.z) * Math.cos(p.heading);
        if (along > 0 && p.speed > 0) {
          if (along <= 3.2) { p.speed = 0; usedProfile = true; } // arrived: full stop at the gate
          else {
            const hold = (along - 3.2) * 2.2; // ease off so the car stops ~3 m before the gate
            if (p.speed > hold) p.speed = Math.max(hold, p.speed - 26 * dt);
            usedProfile = true;
          }
        }
      }
      if (!usedProfile) {
        const dec = 16 * dt;
        p.speed = Math.abs(p.speed) <= dec ? 0 : p.speed - Math.sign(p.speed) * dec;
      }
    }
    // ramp gravity: climbing scrubs a little speed, descending gains a little
    if (p.tollTimer <= 0 && Math.abs(slopeSmooth.current) > 0.008 && (Math.abs(p.speed) > 0.4 || accelIn)) {
      p.speed -= Math.sin(slopeSmooth.current) * 5.2 * dt;
    }
    // drag + rolling resistance
    p.speed -= p.speed * (accelIn ? 0.06 : 0.32) * dt; // low drag at full throttle so the car reaches its 120 km/h limit; engine braking when coasting
    if (!accelIn && !brakeIn && Math.abs(p.speed) < 0.6) p.speed *= Math.pow(0.02, dt);
    p.speed = THREE.MathUtils.clamp(p.speed, -MAX_REVERSE, MAX_SPEED * (1 - dmgNorm * 0.3));

    // --- bicycle-model yaw ---
    const grip = hand ? 1.45 : 1;
    if (!p.towed && Math.abs(p.speed) > 0.05) {
      p.heading -= (p.speed / WHEELBASE) * Math.tan(p.steer) * grip * dt * (hand ? 0.82 : 1);
    }
    const fwd = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
    // movement + elevation in substeps (>=90 Hz): road height sampled at BOTH
    // axles and averaged, so edge switches at ramp joints / deck merges
    // spread over the wheelbase instead of stepping the car up/down; the
    // substepping also keeps ramp climbs smooth at low frame rates.
    // (while towed, TowService drives the car)
    if (!p.towed) {
      const steps = Math.max(1, Math.min(6, Math.ceil(dt / (1 / 90))));
      const sdt = dt / steps;
      for (let si = 0; si < steps; si++) {
        p.pos.addScaledVector(fwd, p.speed * sdt);
        const gyF = groundHeightAt(network, p.pos.x + fwd.x * 1.35, p.pos.z + fwd.z * 1.35, p.heading, p.pos.y);
        const gyR = groundHeightAt(network, p.pos.x - fwd.x * 1.35, p.pos.z - fwd.z * 1.35, p.heading, p.pos.y);
        const gyS = (gyF + gyR) / 2;
        const dyRaw = (gyS - p.pos.y) * Math.min(1, sdt * 16);
        const dyMax = (2 + Math.abs(p.speed) * 0.45) * sdt;
        // sinking settles faster than rising (no snap-up lurch, no floaty drop)
        p.pos.y += Math.max(-dyMax * 1.6, Math.min(dyMax, dyRaw));
        slopeSmooth.current += (Math.atan2(gyF - gyR, 2.7) - slopeSmooth.current) * Math.min(1, sdt * 5);
      }
    }

    // --- collisions: buildings as oriented boxes (OBB push-out) + world bounds ---
    const b = network.bounds, m = 14;
    p.pos.x = THREE.MathUtils.clamp(p.pos.x, b.minX + m, b.maxX - m);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, b.minZ + m, b.maxZ - m);
    crashCooldown.current -= dt;
    if (!p.towed) {
    for (const bd of network.buildings) {
      const dx = p.pos.x - bd.x, dz = p.pos.z - bd.z;
      const ry = bd.ry ?? 0;
      const boundR = Math.hypot(bd.w, bd.d) / 2 + 2.4;
      if (dx * dx + dz * dz > boundR * boundR) continue;
      const cos = Math.cos(ry), sin = Math.sin(ry);
      const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      const hw = bd.w / 2 + 2.2, hd = bd.d / 2 + 2.2;
      if (Math.abs(lx) > hw || Math.abs(lz) > hd) continue;
      let clx = lx, clz = lz;
      if (hw - Math.abs(lx) < hd - Math.abs(lz)) clx = Math.sign(lx || 1) * hw;
      else clz = Math.sign(lz || 1) * hd;
      p.pos.x = bd.x + clx * cos + clz * sin;
      p.pos.z = bd.z - clx * sin + clz * cos;
      if (Math.abs(p.speed) > 3 && crashCooldown.current <= 0) {
        if (store.damageEnabled) p.damage = Math.min(100, p.damage + (Math.abs(p.speed) - 2.5) * 2.4);
        p.speed *= 0.35; crashCooldown.current = 0.4;
      } else p.speed *= 0.82;
    }
    // soft traffic collision (traffic + police patrols)
    for (const t of [...trafficDots, ...policeDots]) {
      const dx = p.pos.x - t.x, dz = p.pos.z - t.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 12 && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        p.pos.x += (dx / d) * (3.6 - d) * 0.5; p.pos.z += (dz / d) * (3.6 - d) * 0.5;
        if (crashCooldown.current <= 0) {
          if (store.damageEnabled && Math.abs(p.speed) > 4) p.damage = Math.min(100, p.damage + (Math.abs(p.speed) - 3) * 1.8);
          p.speed *= 0.45; crashCooldown.current = 0.5;
        }
      }
    }

    } // end collision block (skipped while towed)

    // --- elevation: ride the deck/ramps; parapet railings keep the car on
    // the bridge; toll plaza when changing level ---
    let slopePitch = slopeSmooth.current;
    if (!p.towed) {
      let gy = groundHeightAt(network, p.pos.x, p.pos.z, p.heading, p.pos.y);
      // --- railing collision: an invisible wall just inside the visible
      // concrete parapet, so the car scrapes along instead of falling off ---
      if (gy > 1.0) {
        let bestD = Infinity, best: (typeof elev.list)[number] | null = null, bestT = 0, bestCx = 0, bestCz = 0;
        for (const it of elev.list) {
          const e = it.e;
          if (p.pos.x < Math.min(e.ax, e.bx) - 16 || p.pos.x > Math.max(e.ax, e.bx) + 16) continue;
          if (p.pos.z < Math.min(e.az, e.bz) - 16 || p.pos.z > Math.max(e.az, e.bz) + 16) continue;
          let t = ((p.pos.x - e.ax) * it.dx + (p.pos.z - e.az) * it.dz) / it.len2;
          t = Math.max(0, Math.min(1, t));
          const ey = e.yA + (e.yB - e.yA) * t;
          if (Math.abs(ey - gy) > 2.5) continue;
          const cx = e.ax + it.dx * t, cz = e.az + it.dz * t;
          const d = Math.hypot(p.pos.x - cx, p.pos.z - cz);
          if (d < bestD) { bestD = d; best = it; bestT = t; bestCx = cx; bestCz = cz; }
        }
        if (best) {
          const e = best.e, limit = best.hw - 1.35;
          const along = bestT * best.len, fromEnd = Math.min(along, best.len - along);
          let clamped = false;
          if (fromEnd > 2.2) {
            if (bestD > limit && bestD > 0.001) {
              const nx = (p.pos.x - bestCx) / bestD, nz = (p.pos.z - bestCz) / bestD;
              p.pos.x = bestCx + nx * limit; p.pos.z = bestCz + nz * limit; clamped = true;
            }
          } else {
            const endId = along < best.len / 2 ? e.a : e.b;
            const nd = elev.nodes.get(endId);
            if (nd) {
              const dxn = p.pos.x - nd.x, dzn = p.pos.z - nd.z, dn = Math.hypot(dxn, dzn);
              if (nd.sealed) { // dead-end deck terminus: wall across the end
                const ux = best.dx / best.len, uz = best.dz / best.len, outward = endId === e.a ? -1 : 1;
                const rel = (dxn * ux + dzn * uz) * outward;
                if (rel > 0) { p.pos.x -= ux * outward * rel; p.pos.z -= uz * outward * rel; }
                if (dn > nd.limit && dn > 0.001) { p.pos.x = nd.x + (dxn / dn) * nd.limit; p.pos.z = nd.z + (dzn / dn) * nd.limit; }
                clamped = true;
              } else if (dn > nd.limit && dn > 0.001) { // junction mouth: stay within the node disc
                p.pos.x = nd.x + (dxn / dn) * nd.limit; p.pos.z = nd.z + (dzn / dn) * nd.limit; clamped = true;
              }
            }
          }
          if (clamped) {
            p.speed *= Math.max(0, 1 - 1.6 * dt); // scraping the rail scrubs speed
            if (Math.abs(p.speed) > 7 && crashCooldown.current <= 0) {
              if (store.damageEnabled) p.damage = Math.min(100, p.damage + (Math.abs(p.speed) - 5) * 0.7);
              crashCooldown.current = 0.5;
              sound.shift(0.4);
            }
            gy = groundHeightAt(network, p.pos.x, p.pos.z, p.heading, p.pos.y);
          }
        }
      }
      // vertical follow + slope live in the substepped movement block above
      slopePitch = slopeSmooth.current;
      tollCooldown.current -= dt;
      // toll plaza sits mid-ramp (middle of the green line): stop when the
      // car reaches the gate at its own level, whichever direction it climbs
      if (playing && p.tollTimer <= 0 && tollCooldown.current <= 0) {
        for (const t of network.tolls) {
          if (Math.abs(p.pos.y - t.y) < 2.2 && Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < 12) {
            p.tollTimer = 3; tollCooldown.current = 10; tollTarget.current = { x: t.x, z: t.z }; sound.shift(0.6); break;
          }
        }
      }
      prevGroundY.current = gy;
    }

    // --- fuel pump: refuel + repair while parked at a station ---
    p.refuelling = false;
    if (playing && !p.towed) {
      for (const fs of fuelStations) {
        if (Math.hypot(p.pos.x - fs.x, p.pos.z - fs.z) < 13 && Math.abs(p.speed) < 0.6) {
          if (p.fuel < 100 || (store.damageEnabled && p.damage > 0)) {
            p.refuelling = true;
            p.fuel = Math.min(100, p.fuel + dt * 26);
            if (store.damageEnabled) p.damage = Math.max(0, p.damage - dt * 16);
          }
          break;
        }
      }
    }

    // --- apply visuals ---
    group.current.position.set(p.pos.x, p.pos.y, p.pos.z);
    group.current.rotation.y = p.heading;
    const speedNorm = Math.min(1, Math.abs(p.speed) / MAX_SPEED);
    body.current.position.y = Math.sin(state.clock.elapsedTime * 26) * 0.008 * speedNorm + (accelIn ? -0.015 : 0);
    const shake = dmgNorm > 0.15 ? Math.sin(state.clock.elapsedTime * 29) * 0.06 * dmgNorm * (Math.abs(p.speed) > 1 ? 1 : 0.4) : 0;
    body.current.rotation.x = THREE.MathUtils.lerp(body.current.rotation.x, (accelIn ? 0.02 : brakeIn ? -0.025 : 0) + dmgNorm * 0.035 - slopePitch * 0.9, dt * 6);
    body.current.rotation.z = THREE.MathUtils.lerp(body.current.rotation.z, -p.steer * Math.min(1, Math.abs(p.speed) / 14) * 0.05 + shake * 0.18, dt * 5);
    wheelSpin.current += (p.speed * dt) / 0.34;
    spinRefs.current.forEach((g) => { if (g) g.rotation.x = wheelSpin.current; });
    if (steerRefs.current[0]) steerRefs.current[0].rotation.y = -(p.steer + shake);
    if (steerRefs.current[1]) steerRefs.current[1].rotation.y = -(p.steer + shake);
    if (brakeMat.current) brakeMat.current.emissiveIntensity = p.braking ? 3.2 : 0.7;
    if (steeringWheelRef.current) steeringWheelRef.current.rotation.z = -(p.steer + shake) * 2.2;

    // --- damage smoke from the hood ---
    {
      const smoking = playing && store.damageEnabled && p.damage > 25;
      const cosH = Math.cos(p.heading), sinH = Math.sin(p.heading);
      for (let i = 0; i < smokeState.current.length; i++) {
        const sp = smokeRefs.current[i];
        if (!sp) continue;
        const st = smokeState.current[i];
        const mat = sp.material as THREE.SpriteMaterial;
        st.age += dt;
        if (st.age >= st.life) {
          st.age = 0; st.life = 0.9 + Math.random() * 0.8;
          st.vx = (Math.random() - 0.5) * 0.5 - fwd.x * (0.4 + Math.random() * 0.5);
          st.vz = (Math.random() - 0.5) * 0.5 - fwd.z * (0.4 + Math.random() * 0.5);
          st.vy = 1.1 + Math.random() * 0.9;
          if (smoking) {
            const lx = 0.45, lz = 1.55;
            sp.position.set(p.pos.x + lx * cosH + lz * sinH, p.pos.y + 1.0, p.pos.z - lx * sinH + lz * cosH);
            mat.color.set(p.damage > 65 ? '#66665f' : '#9a9da0');
            sp.scale.set(0.55, 0.55, 1);
          }
        }
        if (!smoking) { mat.opacity = 0; continue; }
        const prog = Math.min(1, st.age / st.life);
        sp.position.x += st.vx * dt; sp.position.y += st.vy * dt; sp.position.z += st.vz * dt;
        const sc = 0.55 + prog * 2.4;
        sp.scale.set(sc, sc, 1);
        mat.opacity = (1 - prog) * (p.damage > 65 ? 0.8 : 0.55);
      }
    }

    // --- cameras ---
    if (playing) {
      const sens = store.cameraSensitivity;
      if (store.cameraMode === 'first') {
        // cockpit: driver-side seat (left-hand drive like Bangladesh)
        const local = new THREE.Vector3(-0.38, 1.18, 0.25).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.heading);
        camera.position.copy(p.pos).add(local);
        camera.position.y += Math.sin(state.clock.elapsedTime * 30) * 0.004 * speedNorm;
        lookTarget.current.copy(p.pos).addScaledVector(fwd, 34).add(new THREE.Vector3(0, 0.95, 0));
        camera.lookAt(lookTarget.current);
        camTarget.current.copy(camera.position);
      } else {
        const back = 9.2 + speedNorm * 2.2, up = 3.3 + speedNorm * 0.5;
        camTarget.current.copy(p.pos).addScaledVector(fwd, -back); camTarget.current.y = p.pos.y + up;
        // simple camera collision: lift above rooftops if inside a footprint
        for (const bd of network.buildings) {
          const cdx = camTarget.current.x - bd.x, cdz = camTarget.current.z - bd.z;
          const brad = Math.hypot(bd.w, bd.d) / 2 + 1;
          if (cdx * cdx + cdz * cdz < brad * brad) {
            camTarget.current.y = Math.max(camTarget.current.y, bd.h + 2.5);
          }
        }
        const k = 1 - Math.exp(-4.2 * sens * dt);
        camera.position.lerp(camTarget.current, camera.position.lengthSq() === 0 ? 1 : k);
        if (camera.position.distanceTo(p.pos) < 4) camera.position.copy(camTarget.current);
        lookTarget.current.lerp(new THREE.Vector3(p.pos.x + fwd.x * 7, p.pos.y + 1.25, p.pos.z + fwd.z * 7), 1 - Math.exp(-8 * dt));
        camera.lookAt(lookTarget.current);
      }
    }

    // --- engine revs follow the gearbox: rises through each gear, drops on a shift ---
    const rpmTarget = engineOn ? Math.min(1, rpmRaw + (accelIn && Math.abs(p.speed) < 0.6 ? 0.18 : 0)) : 0; // dead engine: revs fall to zero
    p.rpm += (rpmTarget - p.rpm) * Math.min(1, dt * (engineOn ? 7 : 3.5));
    p.rpm = THREE.MathUtils.clamp(p.rpm, engineOn ? 0.07 : 0, 1);
    if (playing && !p.towed) {
      p.distanceM += Math.abs(p.speed) * dt;
      p.topSpeedKmh = Math.max(p.topSpeedKmh, Math.abs(p.speed) * 3.6);
    }

    // --- audio / HUD sync (throttled store writes) ---
    if (playing) {
      sound.update(p.rpm, p.throttle, engineOn);
    }
    p.frameCount++;
    fpsAcc.current.frames++; fpsAcc.current.time += rawDt;
    if (fpsAcc.current.time >= 0.5) {
      p.fps = Math.round(fpsAcc.current.frames / fpsAcc.current.time);
      fpsAcc.current = { frames: 0, time: 0 };
    }
    if (p.frameCount % 5 === 0) {
      const gear = p.speed < -0.35 ? 'R' : Math.abs(p.speed) <= 0.35 ? 'N' : String(p.gear);
      const dmgRounded = store.damageEnabled ? Math.round(p.damage) : 0;
      const rpmPct = Math.round(p.rpm * 100);
      const odo = Math.round((p.distanceM / 1000) * 10) / 10;
      const topKmh = Math.round(p.topSpeedKmh);
      const tollSec = Math.max(0, Math.ceil(p.tollTimer));
      if (store.speedKmh !== Math.round(Math.abs(p.speed) * 3.6) || store.gear !== gear || store.rpm !== rpmPct || store.odometerKm !== odo || store.topSpeedKmh !== topKmh || store.tollSec !== tollSec || Math.abs(store.fuel - p.fuel) > 0.4 || store.fps !== p.fps || store.damage !== dmgRounded || store.refuelling !== p.refuelling || store.towed !== p.towed) {
        store.set({ speedKmh: Math.round(Math.abs(p.speed) * 3.6), gear, rpm: rpmPct, odometerKm: odo, topSpeedKmh: topKmh, tollSec, fuel: Math.max(0, Math.round(p.fuel)), fps: p.fps, damage: dmgRounded, refuelling: p.refuelling, towed: p.towed });
      }
    }
  });

  return (
    <>
    <group ref={group} position={[SPAWN.x, 0, SPAWN.z]} rotation={[0, Math.PI, 0]}>
      <group ref={body}>
        <Sedan color={color} geometries={geometries} brakeMatRef={brakeMat} detailed />
        {/* ---- interior: dashboard, cluster, console, steering (cockpit view) ---- */}
        <mesh position={[0, 0.98, 0.86]}>
          <boxGeometry args={[1.55, 0.22, 0.42]} />
          <meshStandardMaterial color="#23262b" roughness={0.85} />
        </mesh>
        {/* cream upper dashboard (two-tone, like the reference interior) */}
        <mesh position={[0, 1.1, 0.84]}>
          <boxGeometry args={[1.52, 0.055, 0.4]} />
          <meshStandardMaterial color="#d9d2bf" roughness={0.55} />
        </mesh>
        {/* instrument cluster housing + glowing dial face */}
        <mesh position={[-0.38, 1.05, 0.79]}>
          <boxGeometry args={[0.46, 0.13, 0.2]} />
          <meshStandardMaterial color="#15171b" roughness={0.6} />
        </mesh>
        <mesh position={[-0.38, 1.05, 0.688]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[0.43, 0.115]} />
          <meshBasicMaterial map={clusterTex} />
        </mesh>
        {/* centre touchscreen infotainment */}
        <group position={[0.14, 1.04, 0.82]} rotation={[-0.18, 0, 0]}>
          <mesh>
            <boxGeometry args={[0.47, 0.29, 0.035]} />
            <meshStandardMaterial color="#0c0e11" roughness={0.35} />
          </mesh>
          <mesh position={[0, 0, -0.02]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[0.44, 0.26]} />
            <meshBasicMaterial map={screenTex} />
          </mesh>
        </group>
        {/* air vents */}
        {[-0.66, 0.66].map((x) => (
          <group key={x} position={[x, 1.0, 0.645]}>
            <mesh>
              <boxGeometry args={[0.27, 0.1, 0.03]} />
              <meshStandardMaterial color="#101216" roughness={0.6} />
            </mesh>
            {[0.028, 0, -0.028].map((dy) => (
              <mesh key={dy} position={[0, dy, -0.017]} rotation={[0, Math.PI, 0]}>
                <planeGeometry args={[0.23, 0.014]} />
                <meshStandardMaterial color="#5a6068" roughness={0.5} />
              </mesh>
            ))}
          </group>
        ))}
        <mesh position={[0, 0.8, 0.42]}>
          <boxGeometry args={[0.27, 0.24, 0.8]} />
          <meshStandardMaterial color="#1b1e23" roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.98, 0.34]} rotation={[0.3, 0, 0]}>
          <cylinderGeometry args={[0.018, 0.024, 0.18, 8]} />
          <meshStandardMaterial color="#2c2f34" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh position={[0, 1.07, 0.31]}>
          <sphereGeometry args={[0.035, 10, 8]} />
          <meshStandardMaterial color="#101215" roughness={0.45} />
        </mesh>
        <mesh position={[-0.38, 0.97, 0.72]} rotation={[1.15, 0, 0]}>
          <cylinderGeometry args={[0.024, 0.028, 0.36, 8]} />
          <meshStandardMaterial color="#17191d" roughness={0.55} />
        </mesh>
        <group position={[-0.38, 1.03, 0.6]} ref={steeringWheelRef} rotation={[1.05, 0, 0]}>
          <mesh>
            <torusGeometry args={[0.19, 0.028, 8, 28]} />
            <meshStandardMaterial color="#14161a" roughness={0.55} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.35, 0.04, 0.03]} />
            <meshStandardMaterial color="#1d2025" roughness={0.6} />
          </mesh>
          <mesh position={[0, -0.08, 0]}>
            <boxGeometry args={[0.04, 0.2, 0.03]} />
            <meshStandardMaterial color="#1d2025" roughness={0.6} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.055, 0.055, 0.065, 12]} />
            <meshStandardMaterial color="#33373e" metalness={0.5} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0, -0.035]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[0.1, 0.1]} />
            <meshBasicMaterial map={logoTex} transparent />
          </mesh>
          {/* wheel control buttons on the spokes */}
          {[-0.11, 0.11].map((x) => (
            <mesh key={x} position={[x, 0.05, -0.02]} rotation={[0, Math.PI, 0]}>
              <planeGeometry args={[0.055, 0.035]} />
              <meshStandardMaterial color="#22252a" roughness={0.5} />
            </mesh>
          ))}
        </group>
      </group>
      <DetailedWheel x={-0.84} z={1.45} front idx={0} spinRefs={spinRefs} steerRefs={steerRefs} />
      <DetailedWheel x={0.84} z={1.45} front idx={1} spinRefs={spinRefs} steerRefs={steerRefs} />
      <DetailedWheel x={-0.84} z={-1.45} front={false} idx={2} spinRefs={spinRefs} steerRefs={steerRefs} />
      <DetailedWheel x={0.84} z={-1.45} front={false} idx={3} spinRefs={spinRefs} steerRefs={steerRefs} />
    </group>
    {Array.from({ length: 18 }).map((_, i) => (
      <sprite key={i} ref={(el: any) => { smokeRefs.current[i] = el; }} position={[SPAWN.x, -5, SPAWN.z]} scale={[0.6, 0.6, 1]}>
        <spriteMaterial map={smokeTex} transparent opacity={0} depthWrite={false} color="#9a9da0" />
      </sprite>
    ))}
    </>
  );
}
