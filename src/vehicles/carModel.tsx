import type { RefObject } from 'react';
import * as THREE from 'three';

/**
 * Shared low-poly sedan model.
 * Body parts are built from side-profile extrusions (length along profile X ->
 * car forward +Z after rotation), giving a proper hood / windshield / roof /
 * rear-window / trunk silhouette instead of plain boxes.
 */
export interface SedanGeometries {
  body: THREE.ExtrudeGeometry;
  glass: THREE.ExtrudeGeometry;
  roof: THREE.ExtrudeGeometry;
}

function extrudedProfile(points: [number, number][], width: number, bevel: number) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.9,
    bevelSegments: 2,
    steps: 1,
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2); // profile +X (front) -> +Z ; extrusion Z -> width X
  return geo;
}

export function createSedanGeometries(): SedanGeometries {
  const body = extrudedProfile([
    [-2.32, 0.36], [-2.34, 0.66], [-2.18, 0.80], [-1.30, 0.86], [-0.20, 0.88],
    [0.95, 0.86], [1.70, 0.80], [2.18, 0.72], [2.34, 0.58], [2.32, 0.34],
    [1.90, 0.26], [-1.90, 0.26], [-2.20, 0.30],
  ], 1.68, 0.055);
  const glass = extrudedProfile([
    [-1.25, 0.80], [-0.92, 1.18], [-0.62, 1.26], [0.25, 1.26], [0.68, 0.90], [0.55, 0.80],
  ], 1.52, 0.045);
  const roof = extrudedProfile([
    [-0.68, 1.23], [-0.58, 1.315], [0.28, 1.315], [0.40, 1.23],
  ], 1.60, 0.03);
  return { body, glass, roof };
}

interface SedanProps {
  color: string;
  geometries: SedanGeometries;
  /** dynamic brake-light material (player only) */
  brakeMatRef?: RefObject<THREE.MeshStandardMaterial | null>;
  detailed?: boolean;
  /** traffic version: fewer meshes for performance */
  simple?: boolean;
}

export function Sedan({ color, geometries, brakeMatRef, detailed, simple }: SedanProps) {
  return (
    <group>
      {/* lower body with hood / trunk / nose profile */}
      <mesh geometry={geometries.body} castShadow receiveShadow>
        <meshStandardMaterial color={color} metalness={0.55} roughness={0.3} />
      </mesh>
      {/* greenhouse */}
      <mesh geometry={geometries.glass} castShadow>
        <meshStandardMaterial color="#0e141d" metalness={0.45} roughness={0.12} />
      </mesh>
      {/* painted roof panel overhanging the glass */}
      <mesh geometry={geometries.roof} castShadow>
        <meshStandardMaterial color={color} metalness={0.55} roughness={0.3} />
      </mesh>

      {!simple && (<>
      {/* bumpers / valances */}
      <mesh position={[0, 0.42, 2.24]}><boxGeometry args={[1.74, 0.24, 0.22]} /><meshStandardMaterial color="#15171a" roughness={0.65} /></mesh>
      <mesh position={[0, 0.44, -2.26]}><boxGeometry args={[1.74, 0.24, 0.2]} /><meshStandardMaterial color="#15171a" roughness={0.65} /></mesh>
      {/* side skirts */}
      <mesh position={[-0.88, 0.3, 0]}><boxGeometry args={[0.07, 0.16, 2.7]} /><meshStandardMaterial color="#15171a" roughness={0.7} /></mesh>
      <mesh position={[0.88, 0.3, 0]}><boxGeometry args={[0.07, 0.16, 2.7]} /><meshStandardMaterial color="#15171a" roughness={0.7} /></mesh>

      {/* grille + chrome strip */}
      <mesh position={[0, 0.66, 2.34]}><boxGeometry args={[0.88, 0.17, 0.06]} /><meshStandardMaterial color="#0b0c0e" roughness={0.45} metalness={0.4} /></mesh>
      <mesh position={[0, 0.76, 2.34]}><boxGeometry args={[0.92, 0.045, 0.05]} /><meshStandardMaterial color="#cfd4da" metalness={0.9} roughness={0.25} /></mesh>
      </>)}

      {/* LED headlights + indicators */}
      {[-0.62, 0.62].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.7, 2.31]} rotation={[0, x > 0 ? -0.18 : 0.18, 0]}>
            <boxGeometry args={[0.5, 0.11, 0.08]} />
            <meshStandardMaterial color="#fff6cf" emissive="#ffe9a3" emissiveIntensity={1.7} />
          </mesh>
          {!simple && <mesh position={[x + (x > 0 ? 0.3 : -0.3), 0.7, 2.25]} rotation={[0, x > 0 ? -0.3 : 0.3, 0]}>
            <boxGeometry args={[0.16, 0.09, 0.06]} />
            <meshStandardMaterial color="#d98a1f" emissive="#b96a00" emissiveIntensity={0.5} />
          </mesh>}
        </group>
      ))}
      {/* full-width LED tail light bar */}
      <mesh position={[0, 0.74, -2.33]}>
        <boxGeometry args={[1.58, 0.11, 0.06]} />
        <meshStandardMaterial ref={brakeMatRef} color="#7a0d0d" emissive="#ff2222" emissiveIntensity={0.75} />
      </mesh>
      {!simple && (<>
      {/* number plates */}
      <mesh position={[0, 0.46, 2.36]}><boxGeometry args={[0.46, 0.13, 0.02]} /><meshStandardMaterial color="#f2f2e8" roughness={0.5} /></mesh>
      <mesh position={[0, 0.56, -2.37]}><boxGeometry args={[0.46, 0.13, 0.02]} /><meshStandardMaterial color="#f2f2e8" roughness={0.5} /></mesh>
      {/* exhaust */}
      <mesh position={[0.62, 0.27, -2.36]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.05, 0.2, 10]} />
        <meshStandardMaterial color="#8f979e" metalness={0.85} roughness={0.35} />
      </mesh>
      </>)}

      {detailed && (
        <group>
          {/* mirrors */}
          {[-1, 1].map((s) => (
            <group key={s}>
              <mesh position={[s * 0.87, 1.0, 0.66]}><boxGeometry args={[0.17, 0.04, 0.05]} /><meshStandardMaterial color="#15171a" /></mesh>
              <mesh position={[s * 0.97, 1.03, 0.64]} castShadow><boxGeometry args={[0.09, 0.13, 0.2]} /><meshStandardMaterial color={color} metalness={0.5} roughness={0.35} /></mesh>
            </group>
          ))}
          {/* door handles + chrome side trim */}
          {[-1, 1].map((s) => (
            <group key={'d' + s}>
              <mesh position={[s * 0.9, 0.6, 0]}><boxGeometry args={[0.025, 0.04, 3.5]} /><meshStandardMaterial color="#cfd4da" metalness={0.9} roughness={0.25} /></mesh>
              {[0.5, -0.7].map((z) => (
                <mesh key={z} position={[s * 0.9, 0.79, z]}><boxGeometry args={[0.03, 0.035, 0.24]} /><meshStandardMaterial color="#101216" roughness={0.5} /></mesh>
              ))}
            </group>
          ))}
          {/* shark-fin antenna */}
          <mesh position={[0, 1.37, -0.55]} rotation={[0.35, 0, 0]}>
            <coneGeometry args={[0.055, 0.16, 6]} />
            <meshStandardMaterial color={color} roughness={0.4} />
          </mesh>
          {/* windshield wipers */}
          {[-0.36, 0.36].map((x) => (
            <mesh key={x} position={[x, 0.99, 0.58]} rotation={[-0.85, 0, 0]}>
              <boxGeometry args={[0.035, 0.02, 0.52]} />
              <meshStandardMaterial color="#101216" roughness={0.6} />
            </mesh>
          ))}
          {/* rear-view mirror (seen from cockpit) */}
          <mesh position={[0, 1.2, 0.52]} rotation={[0.25, 0, 0]}>
            <boxGeometry args={[0.3, 0.09, 0.03]} />
            <meshStandardMaterial color="#14161a" metalness={0.6} roughness={0.3} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Detailed alloy wheel for the player car (tire + rim + spokes). */
export function DetailedWheel({ x, z, front, idx, spinRefs, steerRefs }: any) {
  return (
    <group position={[x, 0.34, z]} ref={front ? (el: any) => { steerRefs.current[idx] = el; } : undefined}>
      <group ref={(el: any) => { spinRefs.current[idx] = el; }}>
        <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.34, 0.34, 0.24, 20]} />
          <meshStandardMaterial color="#131313" roughness={0.92} />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 2]} position={[x > 0 ? 0.1 : -0.1, 0, 0]}>
          <cylinderGeometry args={[0.205, 0.205, 0.05, 20]} />
          <meshStandardMaterial color="#c7ccd2" metalness={0.85} roughness={0.3} />
        </mesh>
        {[0, 1, 2, 3, 4].map((i) => (
          <mesh key={i} position={[x > 0 ? 0.135 : -0.135, 0, 0]} rotation={[(i / 5) * Math.PI * 2, 0, 0]}>
            <boxGeometry args={[0.045, 0.36, 0.07]} />
            <meshStandardMaterial color="#9aa1a9" metalness={0.8} roughness={0.35} />
          </mesh>
        ))}
        <mesh rotation={[0, 0, Math.PI / 2]} position={[x > 0 ? 0.14 : -0.14, 0, 0]}>
          <cylinderGeometry args={[0.06, 0.06, 0.06, 12]} />
          <meshStandardMaterial color="#3a3f45" metalness={0.7} roughness={0.4} />
        </mesh>
      </group>
    </group>
  );
}

/** Simple wheel for traffic vehicles. */
export function SimpleWheel({ x, z, r = 0.32, w = 0.22 }: { x: number; z: number; r?: number; w?: number }) {
  return (
    <group position={[x, r, z]}>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[r, r, w, 14]} />
        <meshStandardMaterial color="#141414" roughness={0.9} />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]} position={[x > 0 ? w / 2 : -w / 2, 0, 0]}>
        <cylinderGeometry args={[r * 0.55, r * 0.55, 0.04, 12]} />
        <meshStandardMaterial color="#aeb5bc" metalness={0.65} roughness={0.4} />
      </mesh>
    </group>
  );
}
