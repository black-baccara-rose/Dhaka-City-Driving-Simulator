import { Suspense, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Physics, RigidBody } from '@react-three/rapier';
import type { UttaraNetwork } from '../maps/types';
import City from './City';
import FuelStations from './FuelStations';
import TowService from './TowService';
import PlayerCar from '../vehicles/PlayerCar';
import Traffic from '../traffic/Traffic';
import PoliceCars from './PoliceCars';
import Airport from './Airport';
import { useGameStore } from '../stores/useGameStore';
import { SPAWN } from '../utils/geo';

export const SKY_BLUE = '#87CEEB';

function MenuCamera() {
  const t = useRef(0);
  useFrame((state, dt) => {
    if (useGameStore.getState().screen !== 'menu') return;
    t.current += dt * 0.045;
    const r = 520;
    state.camera.position.set(SPAWN.x + Math.cos(t.current) * r, 230, SPAWN.z + Math.sin(t.current) * r);
    state.camera.lookAt(SPAWN.x, 10, SPAWN.z - 120);
  });
  return null;
}

function Cones() {
  const spots = [
    [8.5, -42], [8.5, -64], [-8.5, -88], [8.5, -112], [-8.5, -136], [8.5, -162], [8.5, -190], [-8.5, -214],
  ] as const;
  return (
    <group>
      {spots.map(([dx, dz], i) => (
        <RigidBody key={i} position={[SPAWN.x + dx, 0.5, SPAWN.z + dz]} colliders="cuboid" restitution={0.35} friction={0.9}>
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

const CLOUDS: [number, number, number, number][] = [
  [-900, 300, -1400, 90], [600, 330, -1100, 120], [1500, 290, -500, 80], [-1600, 310, -300, 110],
  [1100, 350, 900, 100], [-700, 280, 1300, 85], [200, 320, 1700, 130], [-1800, 340, 800, 95],
  [1800, 300, 1400, 105], [300, 360, -1800, 90], [-300, 290, -900, 70], [900, 275, 300, 65],
];

function Clouds() {
  const ref = useRef<THREE.Group>(null!);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.0022;
  });
  return (
    <group ref={ref}>
      {CLOUDS.map(([cx, cy, cz, cs], i) => (
        <group key={i} position={[cx, cy, cz]}>
          {([[0, 0, 0, 1], [0.75, -0.08, 0.15, 0.72], [-0.75, -0.05, -0.1, 0.66], [0.25, 0.14, -0.3, 0.6]] as const).map(([ox, oy, oz, os], j) => (
            <mesh key={j} position={[ox * cs, oy * cs, oz * cs]} scale={[os * cs, os * cs * 0.42, os * cs * 0.7]}>
              <sphereGeometry args={[1, 10, 8]} />
              <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.55} roughness={1} transparent opacity={0.92} />
            </mesh>
          ))}
        </group>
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
      <color attach="background" args={[SKY_BLUE]} />
      <fog attach="fog" args={[SKY_BLUE, renderDistance * 0.35, renderDistance]} />
      <hemisphereLight args={['#cfeeff', '#71806a', 1.05]} />
      <Clouds />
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
          <Airport />
          <Traffic key={trafficCount} network={network} count={trafficCount} />
          <PoliceCars network={network} count={6} />
          <PlayerCar network={network} />
          <TowService network={network} />
          <Cones />
          <FuelStations network={network} />
          <MenuCamera />
        </Physics>
      </Suspense>
    </>
  );
}
export { THREE };
