import type { DesignInput, simulateDesign } from "./antenna";

export type Tab =
  | "studio"
  | "designer"
  | "analyzer"
  | "projects"
  | "integrations"
  | "organizer"
  | "models"
  | "anaconda";
export type Results = ReturnType<typeof simulateDesign>;
export type Design = DesignInput & { name: string };
export interface SavedDesign {
  id: number;
  name: string;
  antennaType: string;
  frequencyGhz: number;
  substrate: string;
  gainDbi: number | null;
  efficiency: number | null;
  s11Db: number | null;
  vswr: number | null;
  bandwidthGhz: number | null;
  params: Design | null;
  createdAt: string;
}
export const ANTENNAS = [
  { id: "Array", name: "Microstrip Patch Array", description: "Four elements in a 2 × 2 planar array" },
  { id: "Patch", name: "Microstrip Patch", description: "Single low-profile rectangular patch" },
  { id: "Dipole", name: "Half-Wave Dipole", description: "Two balanced quarter-wave arms" },
  { id: "Monopole", name: "Quarter-Wave Monopole", description: "Vertical radiator with ground plane" },
  { id: "Yagi", name: "Yagi-Uda", description: "High directivity along the boom" },
  { id: "Horn", name: "Pyramidal Horn", description: "Wideband directional aperture" },
  { id: "Loop", name: "Loop Antenna", description: "Circular wire loop" },
  { id: "Spiral", name: "Archimedean Spiral", description: "Broadband bidirectional radiator" },
  { id: "Vivaldi", name: "Vivaldi", description: "Tapered-slot planar radiator" },
  { id: "Custom", name: "Cross Patch", description: "Two orthogonal patch arms" },
];
export const MATERIALS = [
  { name: "F4BME220", er: 2.2, h: 1.5, loss: 0.0007 },
  { name: "FR4", er: 4.4, h: 1.6, loss: 0.02 },
  { name: "Rogers RO4003C", er: 3.55, h: 0.508, loss: 0.0027 },
  { name: "RT/duroid 5880", er: 2.2, h: 0.787, loss: 0.0009 },
  { name: "Rogers RO4350B", er: 3.66, h: 0.508, loss: 0.0037 },
  { name: "Air / Foam", er: 1.05, h: 3, loss: 0.0002 },
  { name: "Ceramic", er: 9.8, h: 0.635, loss: 0.001 },
];
export const FEEDS = ["Coaxial Probe", "Microstrip", "Inset Feed", "Edge Feed", "Waveguide", "CPW"];
export const POLARIZATIONS = ["Linear", "Circular", "Dual", "Vertical", "Horizontal"];
export const DEFAULT_DESIGN: Design = {
  name: "Patch Array 01",
  antennaType: "Array",
  frequencyGhz: 4.8,
  substrate: "F4BME220",
  thicknessMm: 1.5,
  dielectric: 2.2,
  feedType: "Coaxial Probe",
  polarization: "Linear",
  targetGain: 10,
};
export const typeName = (type: string) => ANTENNAS.find((t) => t.id === type)?.name || type;
export const materialOf = (name: string) => MATERIALS.find((s) => s.name === name) || MATERIALS[1];
export function designFromProject(p: SavedDesign): Design {
  const m = materialOf(p.substrate);
  return {
    ...DEFAULT_DESIGN,
    thicknessMm: m.h,
    dielectric: m.er,
    ...p.params,
    name: p.name,
    antennaType: p.antennaType,
    frequencyGhz: p.frequencyGhz,
    substrate: p.substrate,
    feedType: p.params?.feedType === "50Ω Microstrip" ? "Microstrip" : p.params?.feedType || "Coaxial Probe",
  };
}
export function checkDesign(d: DesignInput) {
  if (!ANTENNAS.some((t) => t.id === d?.antennaType)) return "Select an antenna type.";
  if (!Number.isFinite(d.frequencyGhz) || d.frequencyGhz < 0.1 || d.frequencyGhz > 40)
    return "Set the frequency between 0.1 and 40 GHz.";
  if (!Number.isFinite(d.thicknessMm) || d.thicknessMm < 0.05 || d.thicknessMm > 10)
    return "Set a thickness between 0.05 and 10 mm.";
  if (!Number.isFinite(d.targetGain) || d.targetGain < -10 || d.targetGain > 60)
    return "Set a target gain between −10 and 60 dBi.";
  if (
    typeof d.feedType !== "string" ||
    typeof d.polarization !== "string" ||
    typeof d.substrate !== "string" ||
    !Number.isFinite(d.dielectric) ||
    d.dielectric < 1 ||
    d.dielectric > 30
  )
    return "Check the material and feed settings.";
  return "";
}
export function downloadText(fileName: string, contents: string, type = "text/plain") {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([contents], { type }));
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function fileSlug(name: string) {
  return name.replace(/[^a-z0-9.-]+/gi, "_").slice(0, 100) || "Novaa Antenna";
}
export function ghz(f: number) {
  return f.toFixed(3).replace(/0$/, "");
}
export function db(n: number, digits = 2) {
  return n.toFixed(digits).replace("-", "−");
}
export const kitUrl = "downloads/Novaa_OptionA_Kit.zip";
