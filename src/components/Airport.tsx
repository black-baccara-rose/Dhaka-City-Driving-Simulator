import { useMemo } from 'react';
import * as THREE from 'three';
import { AIRPORT_SITE } from '../maps/loadNetwork';

/**
 * Hazrat Shahjalal International Airport demo (Terminal 3 inspiration),
 * built on the three long straight roads in the NE of the map: the middle
 * strip becomes the runway (14L/32R), the flanking strips read as parallel
 * taxiways/service roads, and the terminal + apron sit on the city side.
 * Local frame: +X along the strips, +Z toward the city (west).
 */

function signTexture(lines: string[], w = 2048, h = 160, font = 84) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#123a5c'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffd23e'; g.fillRect(0, h - 10, w, 10);
  g.fillStyle = '#ffffff';
  g.font = `bold ${font}px Arial`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((ln, i) => g.fillText(ln, w / 2, (h / lines.length) * (i + 0.52)));
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  return tex;
}

function runwayNumberTexture(text: string) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 512, 256);
  g.fillStyle = '#f4f6f8';
  g.font = 'bold 150px Arial';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 134);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  return tex;
}

const Slab = ({ p, s, color }: { p: [number, number, number]; s: [number, number, number]; color: string }) => (
  <mesh position={p} receiveShadow>
    <boxGeometry args={s} />
    <meshStandardMaterial color={color} roughness={0.95} />
  </mesh>
);

function Airliner({ position, ry = 0 }: { position: [number, number, number]; ry?: number }) {
  const white = '#eef1f3';
  return (
    <group position={position} rotation={[0, ry, 0]}>
      {/* fuselage */}
      <mesh position={[0, 4.1, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[2.8, 2.8, 36, 20]} />
        <meshStandardMaterial color={white} roughness={0.35} metalness={0.15} />
      </mesh>
      <mesh position={[18.6, 4.1, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
        <coneGeometry args={[2.8, 5, 20]} />
        <meshStandardMaterial color={white} roughness={0.35} metalness={0.15} />
      </mesh>
      {/* cockpit windows */}
      <mesh position={[19.4, 5.3, 0]} rotation={[0, 0, -0.5]}>
        <boxGeometry args={[2.4, 1.1, 3.4]} />
        <meshStandardMaterial color="#16222e" roughness={0.15} metalness={0.4} />
      </mesh>
      {/* Biman-style cheatline + belly stripe */}
      <mesh position={[0, 3.4, 2.82]}>
        <boxGeometry args={[34, 0.5, 0.06]} />
        <meshStandardMaterial color="#006a4e" roughness={0.5} />
      </mesh>
      <mesh position={[0, 3.4, -2.82]}>
        <boxGeometry args={[34, 0.5, 0.06]} />
        <meshStandardMaterial color="#006a4e" roughness={0.5} />
      </mesh>
      {/* wings */}
      <mesh position={[-1, 3.1, 0]} rotation={[0, 0.28, 0.06]} castShadow>
        <boxGeometry args={[5.5, 0.35, 33]} />
        <meshStandardMaterial color={white} roughness={0.4} metalness={0.2} />
      </mesh>
      {/* engines */}
      {[-8.5, 8.5].map((z) => (
        <mesh key={z} position={[1.6, 2.2, z]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[1.05, 1.05, 3.6, 14]} />
          <meshStandardMaterial color="#c8cfd4" roughness={0.4} metalness={0.3} />
        </mesh>
      ))}
      {/* tail fin (green with red tip) + stabilizers */}
      <mesh position={[-16.8, 8.6, 0]} rotation={[0, 0, 0.22]} castShadow>
        <boxGeometry args={[4.4, 7, 0.4]} />
        <meshStandardMaterial color="#006a4e" roughness={0.45} />
      </mesh>
      <mesh position={[-16.2, 11.4, 0]} rotation={[0, 0, 0.22]}>
        <boxGeometry args={[3.4, 1.6, 0.44]} />
        <meshStandardMaterial color="#f42a41" roughness={0.45} />
      </mesh>
      <mesh position={[-17.2, 5.6, 0]}>
        <boxGeometry args={[3, 0.3, 11]} />
        <meshStandardMaterial color={white} roughness={0.4} />
      </mesh>
      {/* landing gear + wheels */}
      {[16, -1, -1].map((x, i) =>
        [-1.1, 1.1].map((z) => (
          <group key={`${x}-${z}-${i}`} position={[x, 0, z]}>
            <mesh position={[0, 1.2, 0]}>
              <boxGeometry args={[0.4, 2.4, 0.4]} />
              <meshStandardMaterial color="#555c61" metalness={0.5} roughness={0.4} />
            </mesh>
            <mesh position={[0, 0.5, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.5, 0.5, 0.35, 10]} />
              <meshStandardMaterial color="#15181a" roughness={0.9} />
            </mesh>
          </group>
        )),
      )}
    </group>
  );
}

export default function Airport() {
  const signTex = useMemo(() => signTexture(['HAZRAT SHAHJALAL INTERNATIONAL AIRPORT', 'TERMINAL 3'], 2048, 220, 78), []);
  const num14 = useMemo(() => runwayNumberTexture('14L'), []);
  const num32 = useMemo(() => runwayNumberTexture('32R'), []);
  const dashes = useMemo(() => Array.from({ length: 27 }, (_, i) => -555 + i * 38), []);
  const parkCars = useMemo(() => {
    const cols = ['#b8bcc0', '#7a8288', '#3e5a78', '#8c2f39', '#e3e6e8', '#2f4f3e'];
    return Array.from({ length: 28 }, (_, i) => ({
      x: -202 + (i % 14) * 8.4,
      z: i < 14 ? 133 : 149,
      ry: i < 14 ? 0 : Math.PI,
      c: cols[i % cols.length],
    }));
  }, []);

  return (
    <group position={[AIRPORT_SITE.x, 0, AIRPORT_SITE.z]} rotation={[0, AIRPORT_SITE.ry, 0]}>
      {/* ---- runway over the middle strip (local z = -269) ---- */}
      <Slab p={[-80, 0.14, -269]} s={[1040, 0.16, 44]} color="#2e3237" />
      {[-290.5, -247.5].map((z) => (
        <mesh key={z} position={[-80, 0.24, z]}>
          <boxGeometry args={[1040, 0.03, 0.7]} />
          <meshStandardMaterial color="#e8ecf0" roughness={0.8} />
        </mesh>
      ))}
      {dashes.map((x) => (
        <mesh key={x} position={[x, 0.24, -269]}>
          <boxGeometry args={[18, 0.03, 0.9]} />
          <meshStandardMaterial color="#e8ecf0" roughness={0.8} />
        </mesh>
      ))}
      {[-585, 425].map((x) => (
        <group key={x}>
          {Array.from({ length: 8 }, (_, i) => (
            <mesh key={i} position={[x, 0.24, -269 + (i - 3.5) * 4.6]}>
              <boxGeometry args={[16, 0.03, 2.2]} />
              <meshStandardMaterial color="#e8ecf0" roughness={0.8} />
            </mesh>
          ))}
        </group>
      ))}
      <mesh position={[-545, 0.26, -269]} rotation={[-Math.PI / 2, 0, Math.PI / 2]}>
        <planeGeometry args={[14, 30]} />
        <meshBasicMaterial map={num14} transparent />
      </mesh>
      <mesh position={[385, 0.26, -269]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]}>
        <planeGeometry args={[14, 30]} />
        <meshBasicMaterial map={num32} transparent />
      </mesh>

      {/* ---- taxiways from runway to apron ---- */}
      {[-250, 150].map((x) => (
        <group key={x}>
          <Slab p={[x, 0.12, -162]} s={[20, 0.14, 214]} color="#3a3f45" />
          <mesh position={[x, 0.22, -162]}>
            <boxGeometry args={[0.6, 0.03, 214]} />
            <meshStandardMaterial color="#ffd23e" roughness={0.8} />
          </mesh>
        </group>
      ))}

      {/* ---- apron ---- */}
      <Slab p={[0, 0.12, -2]} s={[520, 0.16, 120]} color="#969ca0" />
      {[-120, 140].map((x) => (
        <mesh key={x} position={[x, 0.22, -8]}>
          <boxGeometry args={[70, 0.03, 0.7]} />
          <meshStandardMaterial color="#ffd23e" roughness={0.8} />
        </mesh>
      ))}

      {/* ---- Terminal 3 demo ---- */}
      <group>
        {/* podium + upper block (glass airside face looks east, toward -Z) */}
        <mesh position={[0, 4, 95]} castShadow receiveShadow>
          <boxGeometry args={[340, 8, 64]} />
          <meshStandardMaterial color="#cfd6da" roughness={0.7} />
        </mesh>
        <mesh position={[0, 11.2, 66]}>
          <boxGeometry args={[334, 9.5, 1.4]} />
          <meshStandardMaterial color="#7fb6c9" roughness={0.08} metalness={0.25} transparent opacity={0.62} />
        </mesh>
        <mesh position={[0, 14.5, 98]} castShadow>
          <boxGeometry args={[308, 7, 52]} />
          <meshStandardMaterial color="#dde3e7" roughness={0.6} />
        </mesh>
        {/* shallow-pitched roof slabs + skylight spine (T3 wave hint) */}
        <mesh position={[0, 19.4, 82]} rotation={[0.13, 0, 0]} castShadow>
          <boxGeometry args={[322, 1, 30]} />
          <meshStandardMaterial color="#5b6a72" roughness={0.5} metalness={0.3} />
        </mesh>
        <mesh position={[0, 19.4, 114]} rotation={[-0.13, 0, 0]} castShadow>
          <boxGeometry args={[322, 1, 30]} />
          <meshStandardMaterial color="#5b6a72" roughness={0.5} metalness={0.3} />
        </mesh>
        <mesh position={[0, 20.4, 98]}>
          <boxGeometry args={[322, 1.2, 9]} />
          <meshStandardMaterial color="#33505e" roughness={0.15} metalness={0.3} />
        </mesh>
        {/* airside sign fascia */}
        <mesh position={[0, 17.6, 65.2]}>
          <boxGeometry args={[210, 5.4, 0.8]} />
          <meshBasicMaterial map={signTex} />
        </mesh>
        {/* landside (west) entrance glass + canopy */}
        <mesh position={[0, 4.6, 127.4]}>
          <boxGeometry args={[290, 8.4, 1.2]} />
          <meshStandardMaterial color="#8fc3d4" roughness={0.1} metalness={0.2} transparent opacity={0.7} />
        </mesh>
        <mesh position={[0, 7.2, 136]} castShadow>
          <boxGeometry args={[310, 0.7, 15]} />
          <meshStandardMaterial color="#8a949a" roughness={0.6} metalness={0.2} />
        </mesh>
        {Array.from({ length: 11 }, (_, i) => (
          <mesh key={i} position={[-150 + i * 30, 3.5, 142]}>
            <boxGeometry args={[0.8, 7, 0.8]} />
            <meshStandardMaterial color="#6d777e" metalness={0.4} roughness={0.5} />
          </mesh>
        ))}
      </group>

      {/* jet bridges to the parked aircraft */}
      {[-120, 140].map((x) => (
        <mesh key={x} position={[x + 12, 4.8, 42]} rotation={[0, x < 0 ? 0.12 : -0.12, 0]} castShadow>
          <boxGeometry args={[3.2, 2.6, 46]} />
          <meshStandardMaterial color="#c3cacc" roughness={0.5} metalness={0.2} />
        </mesh>
      ))}
      <Airliner position={[-120, 0, 16]} />
      <Airliner position={[140, 0, 12]} ry={Math.PI} />

      {/* control tower */}
      <group position={[238, 0, 116]}>
        <mesh position={[0, 21, 0]} castShadow>
          <cylinderGeometry args={[3.2, 5, 42, 14]} />
          <meshStandardMaterial color="#d7dde1" roughness={0.6} />
        </mesh>
        <mesh position={[0, 44.5, 0]} castShadow>
          <cylinderGeometry args={[8, 6.4, 5, 14]} />
          <meshStandardMaterial color="#22303c" roughness={0.12} metalness={0.4} />
        </mesh>
        <mesh position={[0, 47.6, 0]}>
          <cylinderGeometry args={[9, 9, 1.2, 14]} />
          <meshStandardMaterial color="#5b6a72" roughness={0.5} metalness={0.3} />
        </mesh>
        <mesh position={[0, 52, 0]}>
          <cylinderGeometry args={[0.18, 0.3, 8, 6]} />
          <meshStandardMaterial color="#39424a" metalness={0.5} roughness={0.4} />
        </mesh>
      </group>

      {/* fuel farm tanks + cargo shed */}
      {[[196, -38], [196, -24]].map(([x, z]) => (
        <mesh key={`${x}-${z}`} position={[x, 2.6, z]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[2.6, 2.6, 12, 16]} />
          <meshStandardMaterial color="#e8ebed" roughness={0.45} metalness={0.2} />
        </mesh>
      ))}
      <mesh position={[-228, 3.5, -30]} castShadow>
        <boxGeometry args={[36, 7, 20]} />
        <meshStandardMaterial color="#b9c0c4" roughness={0.6} />
      </mesh>

      {/* landside departure road + surface parking */}
      <Slab p={[0, 0.1, 152]} s={[430, 0.14, 15]} color="#34383d" />
      <Slab p={[-150, 0.1, 141]} s={[130, 0.14, 36]} color="#7e858b" />
      {parkCars.map((c, i) => (
        <mesh key={i} position={[c.x, 0.75, c.z]} rotation={[0, c.ry, 0]}>
          <boxGeometry args={[4.2, 1.5, 1.9]} />
          <meshStandardMaterial color={c.c} roughness={0.4} metalness={0.3} />
        </mesh>
      ))}

      {/* apron floodlight masts */}
      {[[-245, -52], [245, -52], [-245, 48], [245, 48]].map(([x, z]) => (
        <group key={`${x}-${z}`} position={[x, 0, z]}>
          <mesh position={[0, 9, 0]} castShadow>
            <cylinderGeometry args={[0.35, 0.55, 18, 8]} />
            <meshStandardMaterial color="#5c666d" metalness={0.5} roughness={0.45} />
          </mesh>
          <mesh position={[0, 18.4, 0]}>
            <boxGeometry args={[3.4, 0.8, 0.8]} />
            <meshStandardMaterial color="#ffd98a" emissive="#ffca55" emissiveIntensity={0.7} roughness={0.4} />
          </mesh>
        </group>
      ))}

      {/* windsock near the runway */}
      <group position={[-320, 0, -218]}>
        <mesh position={[0, 4, 0]}>
          <cylinderGeometry args={[0.15, 0.22, 8, 6]} />
          <meshStandardMaterial color="#cfd4d8" metalness={0.4} roughness={0.5} />
        </mesh>
        <mesh position={[2.4, 7.6, 0]} rotation={[0, 0, Math.PI / 2 + 0.18]}>
          <coneGeometry args={[0.85, 4.6, 10]} />
          <meshStandardMaterial color="#f26d21" roughness={0.7} />
        </mesh>
      </group>
    </group>
  );
}
