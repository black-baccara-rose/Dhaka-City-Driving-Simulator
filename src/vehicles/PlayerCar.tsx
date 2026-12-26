import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { UttaraNetwork } from '../maps/types';
import { playerRef, trafficDots } from '../systems/playerRef';
import { input } from '../systems/input';
import { sound } from '../systems/sound';
import { useGameStore } from '../stores/useGameStore';
import { SPAWN as SPAWN_POS } from '../utils/geo';
import { createSedanGeometries, Sedan, DetailedWheel } from './carModel';

const SPAWN = new THREE.Vector3(SPAWN_POS.x, 0, SPAWN_POS.z);
const MAX_SPEED = 38, MAX_REVERSE = 10, WHEELBASE = 2.7;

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
  const { camera } = useThree();
  const color = useGameStore((s) => s.carColor);
  const geometries = useMemo(() => createSedanGeometries(), []);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const store = useGameStore.getState();
    const playing = store.screen === 'playing';
    const p = playerRef;

    if (p.resetRequested) {
      p.resetRequested = false;
      p.pos.copy(SPAWN); p.heading = SPAWN_POS.heading; p.speed = 0; p.steer = 0; p.fuel = 100;
    }

    const accelIn = playing && input.accel();
    const brakeIn = playing && input.brake();
    const leftIn = playing && input.left();
    const rightIn = playing && input.right();
    const hand = playing && input.handbrake();
    p.throttle = accelIn ? 1 : 0;
    p.braking = brakeIn || hand;

    // --- steering (speed-sensitive) ---
    const steerInput = (rightIn ? 1 : 0) - (leftIn ? 1 : 0); // + = right
    const maxSteer = 0.62 / (1 + Math.abs(p.speed) * 0.045);
    const targetSteer = steerInput * maxSteer;
    p.steer += (targetSteer - p.steer) * Math.min(1, dt * (steerInput !== 0 ? 9 : 7));

    // --- longitudinal dynamics ---
    const engineOn = p.fuel > 0;
    if (accelIn && engineOn) {
      p.speed += 12.5 * (1 - Math.max(0, p.speed) / MAX_SPEED) * dt;
      p.fuel = Math.max(0, p.fuel - dt * 0.55);
    }
    if (brakeIn) {
      if (p.speed > 0.4) { p.speed -= 19 * dt; if (p.fuel > 0) p.fuel = Math.max(0, p.fuel - dt * 0.15); }
      else if (engineOn) { p.speed -= 6.5 * (1 - Math.abs(p.speed) / MAX_REVERSE) * dt; }
    }
    if (hand) {
      const dec = 13 * dt;
      p.speed = Math.abs(p.speed) <= dec ? 0 : p.speed - Math.sign(p.speed) * dec;
    }
    // drag + rolling resistance
    p.speed -= p.speed * 0.32 * dt;
    if (!accelIn && !brakeIn && Math.abs(p.speed) < 0.6) p.speed *= Math.pow(0.02, dt);
    p.speed = THREE.MathUtils.clamp(p.speed, -MAX_REVERSE, MAX_SPEED);

    // --- bicycle-model yaw ---
    const grip = hand ? 1.45 : 1;
    if (Math.abs(p.speed) > 0.05) {
      p.heading -= (p.speed / WHEELBASE) * Math.tan(p.steer) * grip * dt * (hand ? 0.82 : 1);
    }
    const fwd = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
    p.pos.addScaledVector(fwd, p.speed * dt);

    // --- collisions: buildings as AABBs (circle vs box push-out) + world bounds ---
    const b = network.bounds, m = 14;
    p.pos.x = THREE.MathUtils.clamp(p.pos.x, b.minX + m, b.maxX - m);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, b.minZ + m, b.maxZ - m);
    crashCooldown.current -= dt;
    for (const bd of network.buildings) {
      const dx = p.pos.x - bd.x, dz = p.pos.z - bd.z;
      if (Math.abs(dx) > bd.w / 2 + 2.4 || Math.abs(dz) > bd.d / 2 + 2.4) continue;
      const px = bd.w / 2 + 2.2 - Math.abs(dx), pz = bd.d / 2 + 2.2 - Math.abs(dz);
      if (px < pz) p.pos.x = bd.x + Math.sign(dx || 1) * (bd.w / 2 + 2.2);
      else p.pos.z = bd.z + Math.sign(dz || 1) * (bd.d / 2 + 2.2);
      if (Math.abs(p.speed) > 3 && crashCooldown.current <= 0) { p.speed *= 0.35; crashCooldown.current = 0.4; }
      else p.speed *= 0.82;
    }
    // soft traffic collision
    for (const t of trafficDots) {
      const dx = p.pos.x - t.x, dz = p.pos.z - t.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 12 && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        p.pos.x += (dx / d) * (3.6 - d) * 0.5; p.pos.z += (dz / d) * (3.6 - d) * 0.5;
        if (crashCooldown.current <= 0) { p.speed *= 0.45; crashCooldown.current = 0.5; }
      }
    }

    // --- apply visuals ---
    group.current.position.set(p.pos.x, 0, p.pos.z);
    group.current.rotation.y = p.heading;
    const speedNorm = Math.min(1, Math.abs(p.speed) / MAX_SPEED);
    body.current.position.y = Math.sin(state.clock.elapsedTime * 26) * 0.008 * speedNorm + (accelIn ? -0.015 : 0);
    body.current.rotation.x = THREE.MathUtils.lerp(body.current.rotation.x, (accelIn ? 0.02 : brakeIn ? -0.025 : 0), dt * 6);
    body.current.rotation.z = THREE.MathUtils.lerp(body.current.rotation.z, -p.steer * Math.min(1, Math.abs(p.speed) / 14) * 0.05, dt * 5);
    wheelSpin.current += (p.speed * dt) / 0.34;
    spinRefs.current.forEach((g) => { if (g) g.rotation.x = wheelSpin.current; });
    if (steerRefs.current[0]) steerRefs.current[0].rotation.y = -p.steer;
    if (steerRefs.current[1]) steerRefs.current[1].rotation.y = -p.steer;
    if (brakeMat.current) brakeMat.current.emissiveIntensity = p.braking ? 3.2 : 0.7;
    if (steeringWheelRef.current) steeringWheelRef.current.rotation.z = -p.steer * 2.2;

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
        camTarget.current.copy(p.pos).addScaledVector(fwd, -back); camTarget.current.y = up;
        // simple camera collision: lift above rooftops if inside a footprint
        for (const bd of network.buildings) {
          if (Math.abs(camTarget.current.x - bd.x) < bd.w / 2 + 1 && Math.abs(camTarget.current.z - bd.z) < bd.d / 2 + 1) {
            camTarget.current.y = Math.max(camTarget.current.y, bd.h + 2.5);
          }
        }
        const k = 1 - Math.exp(-4.2 * sens * dt);
        camera.position.lerp(camTarget.current, camera.position.lengthSq() === 0 ? 1 : k);
        if (camera.position.distanceTo(p.pos) < 4) camera.position.copy(camTarget.current);
        lookTarget.current.lerp(new THREE.Vector3(p.pos.x + fwd.x * 7, 1.25, p.pos.z + fwd.z * 7), 1 - Math.exp(-8 * dt));
        camera.lookAt(lookTarget.current);
      }
    }

    // --- audio / HUD sync (throttled store writes) ---
    if (playing) {
      const rpm = Math.min(1, Math.abs(p.speed) / 34 * 0.8 + p.throttle * 0.25);
      sound.update(rpm, p.throttle);
    }
    p.frameCount++;
    fpsAcc.current.frames++; fpsAcc.current.time += rawDt;
    if (fpsAcc.current.time >= 0.5) {
      p.fps = Math.round(fpsAcc.current.frames / fpsAcc.current.time);
      fpsAcc.current = { frames: 0, time: 0 };
    }
    if (p.frameCount % 5 === 0) {
      const gear = p.speed < -0.35 ? 'R' : p.speed > 0.35 ? 'D' : playing ? 'N' : 'P';
      if (store.speedKmh !== Math.round(Math.abs(p.speed) * 3.6) || store.gear !== gear || Math.abs(store.fuel - p.fuel) > 0.4 || store.fps !== p.fps) {
        store.set({ speedKmh: Math.round(Math.abs(p.speed) * 3.6), gear: gear as any, fuel: Math.max(0, Math.round(p.fuel)), fps: p.fps });
      }
    }
  });

  return (
    <group ref={group} position={[SPAWN.x, 0, SPAWN.z]} rotation={[0, Math.PI, 0]}>
      <group ref={body}>
        <Sedan color={color} geometries={geometries} brakeMatRef={brakeMat} detailed />
        {/* ---- interior: dashboard, cluster, console, steering (cockpit view) ---- */}
        <mesh position={[0, 0.98, 0.86]}>
          <boxGeometry args={[1.55, 0.22, 0.42]} />
          <meshStandardMaterial color="#23262b" roughness={0.85} />
        </mesh>
        <mesh position={[-0.38, 1.05, 0.79]}>
          <boxGeometry args={[0.44, 0.11, 0.2]} />
          <meshStandardMaterial color="#15171b" roughness={0.6} />
        </mesh>
        {[-0.5, -0.38, -0.26].map((x, i) => (
          <mesh key={x} position={[x, 1.05, 0.685]}>
            <boxGeometry args={[0.07, 0.055, 0.012]} />
            <meshStandardMaterial color={['#35d0ff', '#ffb400', '#ff4040'][i]} emissive={['#35d0ff', '#ffb400', '#ff4040'][i]} emissiveIntensity={1.6} />
          </mesh>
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
            <cylinderGeometry args={[0.05, 0.05, 0.06, 12]} />
            <meshStandardMaterial color="#33373e" metalness={0.5} roughness={0.4} />
          </mesh>
        </group>
      </group>
      <DetailedWheel x={-0.84} z={1.45} front idx={0} spinRefs={spinRefs} steerRefs={steerRefs} />
      <DetailedWheel x={0.84} z={1.45} front idx={1} spinRefs={spinRefs} steerRefs={steerRefs} />
      <DetailedWheel x={-0.84} z={-1.45} front={false} idx={2} spinRefs={spinRefs} steerRefs={steerRefs} />
      <DetailedWheel x={0.84} z={-1.45} front={false} idx={3} spinRefs={spinRefs} steerRefs={steerRefs} />
    </group>
  );
}
