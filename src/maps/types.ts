export interface MapNode { id: string; x: number; z: number; signal: boolean; }
export type EdgeCls = 'main' | 'branch' | 'deck' | 'ramp';
export interface MapEdge {
  id: number; a: string; b: string;
  ax: number; az: number; bx: number; bz: number;
  width: number; name: string; oneway: boolean; avenue: boolean;
  cls: EdgeCls; // main/branch = ground roads (red/black on the new map), deck = overbridge, ramp = its access ramps
  yA: number; yB: number; // endpoint heights in metres (deck = 6, ground = 0, ramps interpolate)
}
export interface TollPoint { x: number; z: number; y: number; ry: number; }
export interface Building { x: number; z: number; w: number; d: number; h: number; color: string; ry?: number; }
export interface UttaraNetwork {
  nodes: Map<string, MapNode>;
  edges: MapEdge[];
  adjacency: Map<string, string[]>;
  buildings: Building[];
  tolls: TollPoint[]; // toll-plaza spots at both ends of every overbridge ramp
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  source: string;
}
