import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { TollPoint } from '../maps/types';
import { playerRef } from '../systems/playerRef';

/** Green highway sign board texture for the toll gantry. */
function makeSignTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b5d3b';
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#ffd54f';
  g.lineWidth = 6;
  g.strokeRect(9, 9, 494, 110);
  g.textAlign = 'center';
  g.fillStyle = '#ffffff';
  g.font = 'bold 52px Arial, sans-serif';
  g.fillText('TOLL PLAZA', 256, 64);
  g.font = 'bold 23px Arial, sans-serif';
  g.fillStyle = '#ffe9a8';
  g.fillText('STOP · PAY TOLL', 256, 100);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

/** Red/white diagonal stripes for the barrier arm. */
function makeStripesTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 48;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2f2f2';
  g.fillRect(0, 0, 256, 48);
  g.fillStyle = '#d32f2f';
  for (let x = -48; x < 256; x += 64) {
    g.beginPath();
    g.moveTo(x, 48);
    g.lineTo(x + 24, 0);
    g.lineTo(x + 52, 0);
    g.lineTo(x + 28, 48);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/**
 * One toll-plaza gate at a ramp end: overhead gantry with a TOLL PLAZA sign,
 * a booth on its island, and a striped barrier arm. The arm drops while the
 * player is held at this toll (playerRef.tollTimer) and rises ~72° when the
 * 3-second wait ends; the signal light beside it shows red/green. Height and
 * radius checks keep gates on other levels (ground road under the deck,
 * neighbouring plaza) from reacting.
 */
function TollGate({ toll }: { toll: TollPoint }) {
  const armRef = useRef<THREE.Group>(null!);
  const lightRef = useRef<THREE.MeshBasicMaterial>(null!);
  const signTex = useMemo(makeSignTexture, []);
  const stripeTex = useMemo(makeStripesTexture, []);

  useFrame((_, dt) => {
    const p = playerRef;
    const nearXZ = Math.hypot(p.pos.x - toll.x, p.pos.z - toll.z) < 22;
    const sameLevel = Math.abs(p.pos.y - toll.y) < 2.5;
    const hold = nearXZ && sameLevel && (p.tollTimer > 0 || Math.abs(p.speed) > 0.5);
    const g = armRef.current;
    if (!g) return;
    const target = hold ? 0 : 1.25; // 0 = arm down across the lane, 1.25 rad ≈ 72° up
    g.rotation.z += (target - g.rotation.z) * Math.min(1, dt * 3.5);
    if (lightRef.current) lightRef.current.color.set(g.rotation.z > 0.9 ? '#2ee66b' : '#ff3b30');
  });

  const hw = 6.6; // gantry half-span: clears the wider deck (15 m) and ramp (12 m) roads
  return (
    <group position={[toll.x, toll.y + 0.02, toll.z]} rotation={[0, toll.ry, 0]}>
      {/* gantry columns + cross beam */}
      {[-hw, hw].map((x) => (
        <mesh key={x} position={[x, 2.7, 0]} castShadow>
          <boxGeometry args={[0.55, 5.4, 0.55]} />
          <meshStandardMaterial color="#5b636b" roughness={0.6} metalness={0.5} />
        </mesh>
      ))}
      <mesh position={[0, 5.25, 0]} castShadow>
        <boxGeometry args={[hw * 2 + 1.4, 0.55, 0.5]} />
        <meshStandardMaterial color="#5b636b" roughness={0.6} metalness={0.5} />
      </mesh>
      {/* sign board (readable from both directions) */}
      <mesh position={[0, 4.5, 0]}>
        <boxGeometry args={[6.6, 1.2, 0.16]} />
        <meshStandardMaterial color="#0b5d3b" roughness={0.7} />
      </mesh>
      <mesh position={[0, 4.5, -0.1]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[6.4, 1.05]} />
        <meshBasicMaterial map={signTex} />
      </mesh>
      <mesh position={[0, 4.5, 0.1]}>
        <planeGeometry args={[6.4, 1.05]} />
        <meshBasicMaterial map={signTex} />
      </mesh>

      {/* toll booth on its island (left edge, driver side for left-hand traffic) */}
      <mesh position={[-3.9, 0.15, -1.2]} receiveShadow>
        <boxGeometry args={[2.0, 0.9, 3.6]} />
        <meshStandardMaterial color="#c8cdd2" roughness={0.9} />
      </mesh>
      <mesh position={[-3.9, 1.65, -1.2]} castShadow>
        <boxGeometry args={[1.5, 2.1, 2.0]} />
        <meshStandardMaterial color="#e8e4da" roughness={0.8} />
      </mesh>
      <mesh position={[-3.9, 2.0, -1.2]}>
        <boxGeometry args={[1.58, 0.75, 2.08]} />
        <meshStandardMaterial color="#20303c" roughness={0.25} metalness={0.4} />
      </mesh>
      <mesh position={[-3.9, 2.8, -1.2]} castShadow>
        <boxGeometry args={[1.9, 0.18, 2.4]} />
        <meshStandardMaterial color="#37424c" roughness={0.7} />
      </mesh>

      {/* barrier cabinet + striped arm (pivots up when the toll clears) */}
      <mesh position={[-3.9, 0.55, 0.95]} castShadow>
        <boxGeometry args={[0.7, 1.1, 0.7]} />
        <meshStandardMaterial color="#d64541" roughness={0.6} />
      </mesh>
      <group ref={armRef} position={[-3.55, 1.18, 0.95]}>
        <mesh position={[3.1, 0, 0]}>
          <boxGeometry args={[6.2, 0.17, 0.08]} />
          <meshBasicMaterial map={stripeTex} />
        </mesh>
      </group>
      {/* signal light on a short pole by the cabinet */}
      <mesh position={[-4.45, 1.15, 0.95]}>
        <cylinderGeometry args={[0.05, 0.05, 2.3, 8]} />
        <meshStandardMaterial color="#5b636b" roughness={0.5} metalness={0.6} />
      </mesh>
      <mesh position={[-4.45, 2.42, 0.95]}>
        <sphereGeometry args={[0.18, 12, 10]} />
        <meshBasicMaterial ref={lightRef} color="#2ee66b" />
      </mesh>
    </group>
  );
}

export default function TollGates({ tolls }: { tolls: TollPoint[] }) {
  return (
    <>
      {tolls.map((t, i) => (
        <TollGate key={i} toll={t} />
      ))}
    </>
  );
}
