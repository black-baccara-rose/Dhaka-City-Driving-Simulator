export interface MapNode { id: string; x: number; z: number; signal: boolean; }
export interface MapEdge {
  id: number; a: string; b: string;
  ax: number; az: number; bx: number; bz: number;
  width: number; name: string; oneway: boolean; avenue: boolean;
}
export interface Building { x: number; z: number; w: number; d: number; h: number; color: string; ry?: number; }
export interface UttaraNetwork {
  nodes: Map<string, MapNode>;
  edges: MapEdge[];
  adjacency: Map<string, string[]>;
  buildings: Building[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  source: string;
}
