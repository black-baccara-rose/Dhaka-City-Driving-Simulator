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
    [-2.32, 0.38], [-2.33, 0.68], [-2.16, 0.82], [-1.28, 0.87], [-0.20, 0.89],
    [0.92, 0.87], [1.68, 0.79], [2.20, 0.70], [2.36, 0.54], [2.33, 0.33],
    [1.90, 0.26], [-1.90, 0.26], [-2.20, 0.31],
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
      {/* wide chrome grille wing + black intake + fog lamps */}
      <mesh position={[0, 0.615, 2.37]}><boxGeometry args={[1.14, 0.07, 0.05]} /><meshStandardMaterial color="#d7dce1" metalness={0.95} roughness={0.18} /></mesh>
      <mesh position={[0, 0.35, 2.32]}><boxGeometry args={[1.52, 0.17, 0.1]} /><meshStandardMaterial color="#0b0c0e" roughness={0.55} /></mesh>
      {[-0.68, 0.68].map((x) => (
        <mesh key={x} position={[x, 0.42, 2.33]}>
          <boxGeometry args={[0.2, 0.08, 0.06]} />
          <meshStandardMaterial color="#fff6cf" emissive="#ffe9a3" emissiveIntensity={1.1} />
        </mesh>
      ))}
      </>)}

      {/* LED headlights + indicators */}
      {[-0.62, 0.62].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.68, 2.32]} rotation={[0, x > 0 ? -0.28 : 0.28, 0]}>
            <boxGeometry args={[0.56, 0.095, 0.08]} />
            <meshStandardMaterial color="#fff6cf" emissive="#ffe9a3" emissiveIntensity={1.7} />
          </mesh>
          <mesh position={[x, 0.605, 2.34]} rotation={[0, x > 0 ? -0.28 : 0.28, 0]}>
            <boxGeometry args={[0.52, 0.032, 0.05]} />
            <meshStandardMaterial color="#eaf6ff" emissive="#bfe3ff" emissiveIntensity={2.2} />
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
          <mesh position={[0, 1.2, 0.52]} rotation={[0.25, 0, 0]} castShadow>
            <boxGeometry args={[0.38, 0.11, 0.03]} />
            <meshStandardMaterial color="#14161a" metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position={[0, 1.196, 0.503]} rotation={[0.25 + Math.PI, 0, 0]}>
            <planeGeometry args={[0.34, 0.085]} />
            <meshStandardMaterial color="#b9c9d1" metalness={0.95} roughness={0.12} />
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
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
          <mesh key={i} position={[x > 0 ? 0.135 : -0.135, 0, 0]} rotation={[(i / 10) * Math.PI * 2 + 0.16, 0, 0]}>
            <boxGeometry args={[0.04, 0.35, 0.042]} />
            <meshStandardMaterial color="#a7aeb5" metalness={0.85} roughness={0.3} />
          </mesh>
        ))}
        <mesh position={[x > 0 ? 0.135 : -0.135, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.185, 0.022, 8, 24]} />
          <meshStandardMaterial color="#c7ccd2" metalness={0.85} roughness={0.25} />
        </mesh>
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


/** Instrument-cluster face: two glowing dials (texture is static; HUD shows live speed). */
export function makeClusterTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#070a0f'; g.fillRect(0, 0, 512, 160);
  const dial = (cx: number, r: number, label: string, col: string) => {
    g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, 84, r, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = col; g.lineWidth = 7;
    g.beginPath(); g.arc(cx, 84, r - 5, Math.PI * 0.75, Math.PI * 2.15); g.stroke();
    g.fillStyle = '#dfe9f2'; g.font = 'bold 19px Arial'; g.textAlign = 'center';
    g.fillText(label, cx, 92);
    g.font = '13px Arial'; g.fillStyle = 'rgba(220,235,250,0.65)';
    g.fillText('0', cx - r + 9, 118); g.fillText('MAX', cx + r - 14, 40);
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.4;
      g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (r - 13), 84 + Math.sin(a) * (r - 13));
      g.lineTo(cx + Math.cos(a) * (r - 3), 84 + Math.sin(a) * (r - 3));
      g.stroke();
    }
  };
  dial(112, 62, 'km/h', '#35d0ff');
  dial(400, 62, 'x1000 rpm', '#ffb400');
  g.fillStyle = '#0e2a3d'; g.fillRect(196, 52, 120, 56);
  g.strokeStyle = 'rgba(53,208,255,0.6)'; g.lineWidth = 2; g.strokeRect(196, 52, 120, 56);
  g.fillStyle = '#9fdcff'; g.font = 'bold 30px Arial'; g.textAlign = 'center';
  g.fillText('ODD', 256, 86);
  g.font = '15px Arial'; g.fillText('14752 km', 256, 138);
  g.fillStyle = '#23e05a'; g.beginPath(); g.arc(196, 24, 6, 0, 7); g.fill();
  g.fillStyle = '#ffd54f'; g.beginPath(); g.arc(256, 24, 6, 0, 7); g.fill();
  g.fillStyle = '#ff4040'; g.beginPath(); g.arc(316, 24, 6, 0, 7); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Centre infotainment touchscreen. */
export function makeTouchscreenTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 512, 320);
  grad.addColorStop(0, '#10243e'); grad.addColorStop(1, '#0a1626');
  g.fillStyle = grad; g.fillRect(0, 0, 512, 320);
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, 0, 512, 38);
  g.fillStyle = '#dfe9f2'; g.font = 'bold 20px Arial'; g.textAlign = 'left';
  g.fillText('12:45', 16, 27);
  g.textAlign = 'right'; g.fillText('Dhaka 32°C', 496, 27);
  const icons: [string, string][] = [
    ['#21c463', 'Phone'], ['#e53935', 'Music'], ['#1e88e5', 'Maps'], ['#8e24aa', 'Video'],
    ['#fb8c00', 'Radio'], ['#00acc1', 'Nav'], ['#43a047', 'Chat'], ['#3949ab', 'Mail'],
    ['#d81b60', 'Photos'], ['#00897b', 'Clock'], ['#6d4c41', 'Settings'], ['#546e7a', 'More'],
  ];
  icons.forEach(([col, label], i) => {
    const x = 28 + (i % 4) * 122, y = 58 + Math.floor(i / 4) * 88;
    g.fillStyle = col;
    g.beginPath(); g.roundRect(x, y, 72, 56, 14); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.beginPath(); g.arc(x + 36, y + 22, 11, 0, 7); g.fill();
    g.fillStyle = '#cfe0ef'; g.font = '16px Arial'; g.textAlign = 'center';
    g.fillText(label, x + 36, y + 76);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Generic steering-wheel emblem (silver ring + bar). */
export function makeLogoTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = '#cfd4da'; g.lineWidth = 9;
  g.beginPath(); g.ellipse(64, 64, 46, 34, 0, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#cfd4da';
  g.fillRect(59, 30, 10, 68);
  g.beginPath(); g.ellipse(64, 64, 30, 20, 0, 0, Math.PI * 2); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
