import { simulateDesign } from "./antenna";
import { fieldCut } from "./radiation";
import { typeName, type Design, type Results } from "./studio";

export function responseCsv(r: Results) {
  return [
    "frequency_GHz,S11_dB,VSWR,realized_gain_dBi",
    ...r.s11Curve.map((p) => [p.freq, p.s11, p.vswr, p.gain].join(",")),
  ].join("\n");
}

export function cutCsv(r: Results) {
  const e = fieldCut(r.profile, 0),
    h = fieldCut(r.profile, 90);
  return [
    "theta_deg,gain_phi0_dBi,gain_phi90_dBi",
    ...e.map((p, i) => [p.angle, p.db.toFixed(5), h[i].db.toFixed(5)].join(",")),
  ].join("\n");
}

// Only numbers from the result are embedded in the executable plot scripts.
export function plotScript(result: Results, language: "matlab" | "python") {
  const row = (values: number[]) => `[${values.map((v) => Number(v.toFixed(7))).join(", ")}]`;
  const f = row(result.s11Curve.map((p) => p.freq)),
    s = row(result.s11Curve.map((p) => p.s11));
  const v = row(result.s11Curve.map((p) => p.vswr));
  const e = row(fieldCut(result.profile, 0).map((p) => p.db)),
    h = row(fieldCut(result.profile, 90).map((p) => p.db));
  if (language === "matlab")
    return `% Ram Antenna Studio | Exported analytical preview, not a full-wave solve
f = ${f};
s = ${s};
v = ${v};
figure('Name','Ram Antenna - S11','Color','w');
plot(f,s,'LineWidth',1.8); grid on; xlabel('Frequency (GHz)'); ylabel('S11 (dB)'); yline(-10,'--');
figure('Name','Ram Antenna - VSWR','Color','w');
plot(f,v,'LineWidth',1.8); grid on; xlabel('Frequency (GHz)'); ylabel('VSWR'); yline(2,'--');
t = deg2rad(0:360);
e = ${e};
h = ${h};
figure('Name','Ram Antenna - Radiation pattern','Color','w');
polarplot(t,e,t,h,'LineWidth',1.6); rlim([${result.gain - 25} ${result.gain}]);
ax=gca; ax.ThetaZeroLocation='top'; ax.ThetaDir='clockwise';
legend('Phi = 0','Phi = 90'); title('Estimated gain (dBi), ${result.resonantFreq} GHz');
`;
  return `# Ram Antenna Studio | Plot the exported preview in Python or Anaconda
# Requires NumPy and Matplotlib. This is not a full-wave solve.
import numpy as np
import matplotlib.pyplot as plt

f = ${f}
s11 = ${s}
vswr = ${v}
e = ${e}
h = ${h}
fig, axes = plt.subplots(2, 1, sharex=True, figsize=(9, 6))
for ax, values, target, label in [(axes[0], s11, -10, 'S11 (dB)'), (axes[1], vswr, 2, 'VSWR')]:
    ax.plot(f, values, lw=2, color='#ff722d')
    ax.set_ylabel(label)
    ax.axhline(target, color='gray', ls='--')
    ax.grid(True, alpha=.25)
axes[1].set_xlabel('Frequency (GHz)')
fig.tight_layout()
fig.savefig('novaa_response.png', dpi=160)
fig, ax = plt.subplots(subplot_kw={'projection':'polar'})
theta = np.radians(np.arange(361))
ax.plot(theta, e, label='Phi = 0°')
ax.plot(theta, h, label='Phi = 90°')
ax.set_ylim(${result.gain - 25}, ${result.gain})
ax.set_theta_zero_location('N')
ax.set_theta_direction(-1)
ax.legend()
ax.set_title('Estimated gain (dBi), ${result.resonantFreq} GHz')
fig.savefig('novaa_pattern.png', dpi=160)
plt.show()
`;
}

/**
 * Reference (non-sweep) reports are model previews of the CURRENT Studio
 * design, so they must follow it live: when the designer changes frequency,
 * substrate, thickness, feed or polarization, an already-uploaded image/file
 * report re-derives from the new design instead of staying frozen at upload
 * time. Filename hints (frequency/type detected at upload) still win where
 * present. Sweep reports are measurements from the file itself and are
 * returned unchanged.
 */
export function refreshReferenceReport<
  R extends {
    source: string;
    freqHint?: number;
    design: Design;
    antennaType: string;
    model?: Results | null;
    detectedFreq?: number;
    s11?: number;
    vswr?: number;
    bandwidthGhz?: number;
  },
>(report: R, design: Design): R {
  if (report.source !== "reference") return report;
  const d: Design = { ...design, antennaType: report.design.antennaType, name: report.design.name };
  if (report.freqHint && report.freqHint >= 0.1 && report.freqHint <= 40) {
    d.frequencyGhz = report.freqHint;
  }
  const model = simulateDesign(d);
  return {
    ...report,
    design: d,
    model,
    detectedFreq: d.frequencyGhz,
    s11: model.s11,
    vswr: model.vswr,
    bandwidthGhz: model.bandwidthGhz,
    antennaType: typeName(d.antennaType),
  };
}