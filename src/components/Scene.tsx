import { Suspense, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Physics, RigidBody } from '@react-three/rapier';
import type { UttaraNetwork } from '../maps/types';
import City from './City';
import PlayerCar from '../vehicles/PlayerCar';
import Traffic from '../traffic/Traffic';
import { useGameStore } from '../stores/useGameStore';

function MenuCamera() {
  const t = useRef(0);
  useFrame((state, dt) => {
    if (useGameStore.getState().screen !== 'menu') return;
    t.current += dt * 0.045;
    const r = 520;
    state.camera.position.set(Math.cos(t.current) * r, 230, Math.sin(t.current) * r);
    state.camera.lookAt(0, 10, -60);
  });
  return null;
}

function Cones() {
  const spots = [
    [-6, 60], [-4, 68], [6, 74], [10, 84], [-10, 92], [14, 98], [-14, 110], [3, 118],
  ] as const;
  return (
    <group>
      {spots.map(([x, z], i) => (
        <RigidBody key={i} position={[x, 0.5, z]} colliders="cuboid" restitution={0.35} friction={0.9}>
          <mesh castShadow position={[0, 0, 0]}>
            <coneGeometry args={[0.32, 0.85, 14]} />
            <meshStandardMaterial color="#e85d04" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.02, 0]}><boxGeometry args={[0.62, 0.06, 0.62]} /><meshStandardMaterial color="#c44a02" /></mesh>
        </RigidBody>
      ))}
    </group>
  );
}

export default function Scene({ network }: { network: UttaraNetwork }) {
  const quality = useGameStore((s) => s.quality);
  const renderDistance = useGameStore((s) => s.renderDistance);
  const trafficCount = useGameStore((s) => s.trafficDensity);
  const shadowSize = quality === 'high' ? 2048 : 1024;
  return (
    <>
      <fog attach="fog" args={['#c2d8e4', renderDistance * 0.3, renderDistance]} />
      <hemisphereLight args={['#dff1ff', '#6d7a5e', 0.95]} />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[500, 700, 260]}
        intensity={1.9}
        castShadow={quality !== 'low'}
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-camera-left={-850} shadow-camera-right={850}
        shadow-camera-top={850} shadow-camera-bottom={-850}
        shadow-camera-far={2200} shadow-bias={-0.0006}
      />
      <Suspense fallback={null}>
        <Physics gravity={[0, -9.81, 0]}>
          <City network={network} />
          <Traffic key={trafficCount} network={network} count={trafficCount} />
          <PlayerCar network={network} />
          <Cones />
          <MenuCamera />
        </Physics>
      </Suspense>
    </>
  );
}
export { THREE };
