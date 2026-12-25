// Data contracts for downloadable RF report figures.
export interface FarfieldData {
  phi: number;
  freqGhz: number;
  quantity: string;
  port: string;
  points: { theta: number; db: number }[];
  mainLobeDb: number;
  mainLobeDir: number;
  beamwidth: number;
  sideLobe: number;
}
export interface SParamCurve {
  name: string;
  color: string;
  plotted: boolean;
  values: number[];
}
export interface SParamData {
  freqs: number[];
  fStart: number;
  fStop: number;
  curves: SParamCurve[];
  resonance1: number;
  resonance2: number;
  minS11: number;
  minS22: number;
  ports?: number;
}
