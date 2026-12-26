import { useMemo } from 'react';
import * as THREE from 'three';
import type { UttaraNetwork } from '../maps/types';
import { getFuelStations } from './fuelStationData';

function signTexture() {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 144;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c62828'; g.fillRect(0, 0, 640, 144);
  g.fillStyle = '#ffffff';
  g.font = 'bold 62px Arial, sans-serif';
  g.textAlign = 'center';
  g.fillText('DHAKA FUEL', 320, 66);
  g.fillStyle = '#ffd54f';
  g.font = 'bold 34px Arial, sans-serif';
  g.fillText('PETROL  •  DIESEL  •  CNG', 320, 116);
  g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.strokeRect(4, 4, 632, 136);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function PumpIsland({ side }: { side: number }) {
  return (
    <group>
      <mesh position={[0, 0.11, 0]} receiveShadow>
        <boxGeometry args={[1.2, 0.22, 3.4]} />
        <meshStandardMaterial color="#9aa0a4" roughness={0.9} />
      </mesh>
      {[-0.85, 0.85].map((dz) => (
        <group key={dz} position={[0, 0.22, dz]}>
          <mesh position={[0, 0.68, 0]} castShadow>
            <boxGeometry args={[0.58, 1.36, 0.52]} />
            <meshStandardMaterial color="#c62828" roughness={0.45} metalness={0.25} />
          </mesh>
          <mesh position={[0, 1.42, 0]}>
            <boxGeometry args={[0.62, 0.12, 0.56]} />
            <meshStandardMaterial color="#f2f2e8" roughness={0.5} />
          </mesh>
          <mesh position={[-side * 0.3, 1.05, 0]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
            <planeGeometry args={[0.4, 0.3]} />
            <meshStandardMaterial color="#10151c" roughness={0.25} />
          </mesh>
          <mesh position={[-side * 0.31, 0.72, 0]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
            <planeGeometry args={[0.34, 0.5]} />
            <meshStandardMaterial color="#e8e8e2" roughness={0.5} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export default function FuelStations({ network }: { network: UttaraNetwork }) {
  const stations = useMemo(() => getFuelStations(network), [network]);
  const sign = useMemo(() => signTexture(), []);
  return (
    <group>
      {stations.map((st, i) => (
        <group key={i} position={[st.x, 0, st.z]} rotation={[0, st.ry, 0]}>
          {/* forecourt slab reaching toward the road */}
          <mesh position={[-st.side * 3, 0.06, 0]} receiveShadow>
            <boxGeometry args={[21, 0.12, 24]} />
            <meshStandardMaterial color="#b5b0a2" roughness={0.95} />
          </mesh>
          {/* canopy pillars */}
          {[[-6.5, -7.5], [6.5, -7.5], [-6.5, 7.5], [6.5, 7.5]].map(([px, pz], k) => (
            <mesh key={k} position={[px, 2.25, pz]} castShadow>
              <cylinderGeometry args={[0.18, 0.22, 4.5, 10]} />
              <meshStandardMaterial color="#d8dde2" metalness={0.6} roughness={0.4} />
            </mesh>
          ))}
          {/* canopy roof */}
          <mesh position={[0, 4.55, 0]} castShadow>
            <boxGeometry args={[16, 0.32, 19]} />
            <meshStandardMaterial color="#eef1f3" roughness={0.6} />
          </mesh>
          <mesh position={[0, 4.82, 0]} castShadow>
            <boxGeometry args={[16.5, 0.2, 19.5]} />
            <meshStandardMaterial color="#c62828" roughness={0.5} />
          </mesh>
          {/* fascia sign facing the road */}
          <mesh position={[-st.side * 8.06, 4.55, 0]} rotation={[0, st.side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
            <planeGeometry args={[18.5, 1.9]} />
            <meshBasicMaterial map={sign} />
          </mesh>
          {/* pump islands */}
          <group position={[0, 0, -3.6]}><PumpIsland side={st.side} /></group>
          <group position={[0, 0, 3.6]}><PumpIsland side={st.side} /></group>
          {/* small shop behind the canopy */}
          <group position={[st.side * 12, 0, -3]}>
            <mesh position={[0, 1.6, 0]} castShadow>
              <boxGeometry args={[6, 3.2, 10]} />
              <meshStandardMaterial color="#e6dfd0" roughness={0.85} />
            </mesh>
            <mesh position={[0, 3.35, 0]}>
              <boxGeometry args={[6.6, 0.3, 10.6]} />
              <meshStandardMaterial color="#c62828" roughness={0.6} />
            </mesh>
            <mesh position={[-st.side * 3.4, 2.5, 0]} rotation={[0, 0, st.side * 0.22]}>
              <boxGeometry args={[2.4, 0.08, 9]} />
              <meshStandardMaterial color="#1e7a34" roughness={0.7} />
            </mesh>
          </group>
          {/* price totem near the road entrance */}
          <group position={[-st.side * 8.5, 0, 9.5]}>
            <mesh position={[0, 3, 0]} castShadow>
              <cylinderGeometry args={[0.12, 0.16, 6, 8]} />
              <meshStandardMaterial color="#3c4147" metalness={0.6} roughness={0.5} />
            </mesh>
            <mesh position={[-st.side * 0.14, 5.2, 0]} rotation={[0, st.side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
              <planeGeometry args={[2.6, 1.9]} />
              <meshBasicMaterial map={sign} side={THREE.DoubleSide} />
            </mesh>
          </group>
          {/* a few cones on the forecourt */}
          {[[-6, -10.5], [-6, 10.5], [5, -10.5]].map(([px, pz], k) => (
            <mesh key={k} position={[px, 0.42, pz]} castShadow>
              <coneGeometry args={[0.3, 0.8, 12]} />
              <meshStandardMaterial color="#e85d04" roughness={0.6} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
