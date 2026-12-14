/** GET /api/views/bureaucracy: the props of frontend/src/app/bureaucracy/page.tsx. */
export interface BureaucraticLevel {
  id: string;
  hierarchy: string;
  level: number;
  title: string;
  description: string;
}

export interface CivilService {
  id: string;
  name: string;
  description: string;
  exam: string;
  cadre: string;
}

export interface BureaucracyView {
  levels: BureaucraticLevel[];
  services: CivilService[];
  ministryCount: number;
}
