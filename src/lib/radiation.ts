// Approximate far-field envelopes for design exploration, not a full-wave solution.
// Coordinates: theta is measured from +Z; phi rotates in the X-Y plane.
export interface FieldProfile {
  type: string;
  gain: number;
  beamwidth: number;
  asymmetry: number;
  backRatio: number;
}

export const radians = Math.PI / 180;
export function profileFor(
  type: string,
  gain: number,
  beamwidth: number,
  polarization: string,
): FieldProfile {
  return {
    type,
    gain,
    beamwidth,
    asymmetry: polarization === "Linear" ? 0.12 : polarization === "Vertical" ? -0.15 : 0.025,
    backRatio: type === "Yagi" || type === "Horn" ? 21 : type === "Patch" ? 16 : 13,
  };
}

function sinc(u: number) {
  return Math.abs(u) < 1e-5 ? 1 : Math.sin(u) / u;
}

/** Normalized field strength, proportional to the square root of radiated power. */
export function fieldAt(theta: number, phi: number, p: FieldProfile) {
  const st = Math.sin(theta),
    ct = Math.cos(theta);
  const cut = 1 + p.asymmetry * Math.cos(2 * phi);
  const back = 10 ** (-p.backRatio / 20);
  const angle = Math.acos(Math.min(1, Math.abs(ct)));
  const halfAngle = Math.max(0.11, (p.beamwidth * radians) / 2);
  const aperture = 1.39156 / Math.sin(halfAngle);
  switch (p.type) {
    case "Dipole":
      return Math.abs(st) < 1e-6 ? 0 : Math.abs(Math.cos(Math.PI * 0.5 * ct) / st);
    case "Monopole":
      return Math.abs(st) ** 1.4 * (ct < 0 ? Math.exp(5 * ct) : 1);
    case "Loop":
      return Math.abs(st) ** 2.6;
    case "Horn":
      return (
        Math.abs(sinc(aperture * st * Math.cos(phi) * 0.85) * sinc(aperture * st * Math.sin(phi) * 1.16)) *
        (ct > 0 ? 0.6 + 0.4 * ct : back)
      );
    case "Yagi": {
      const u = (Math.PI * (1 - ct) * 0.6) / Math.max(0.2, halfAngle);
      return (
        Math.abs(sinc(u * 2.6)) * (1 - st * st * 0.32 * (1 + Math.cos(2 * phi))) +
        back * Math.max(0, -ct) ** 7
      );
    }
    case "Vivaldi":
      return Math.abs(sinc(aperture * angle * cut)) * (ct >= 0 ? 1 : back);
    case "Spiral":
      return Math.abs(ct) ** 1.25 * (1 - 0.1 * Math.cos(2 * phi + 4 * theta) * st ** 2);
    case "Array": {
      // Separable rectangular aperture with a finite ground-plane envelope.
      const size = 1.282 / Math.sin(halfAngle);
      const taper = ct >= 0 ? 1 : back * 0.55 + (1 - back * 0.55) * Math.exp(-((ct / 0.18) ** 2));
      const x = st * Math.cos(phi) * (1 - p.asymmetry * 0.35);
      const y = st * Math.sin(phi) * (1 + p.asymmetry * 0.35);
      return taper * (0.76 * ct * ct + 0.24) * Math.abs(sinc(size * x) * sinc(size * y));
    }
    case "Custom": {
      const u = 4.62 * st;
      return (
        (0.08 + 0.92 * Math.abs(sinc(u * Math.cos(phi)) * sinc(u * Math.sin(phi)))) * (ct > 0 ? 1 : back)
      );
    }
    default: {
      const power = Math.log(0.5) / (2 * Math.log(Math.cos(halfAngle)));
      const forward = Math.max(0, ct) ** (power * cut);
      const edge = 0.12 * (0.35 + 0.65 * Math.cos(2 * phi) ** 2) * st ** 10;
      return Math.sqrt(forward ** 2 + (back * Math.max(0, -ct) ** 1.8) ** 2 + edge ** 2);
    }
  }
}

export function fieldDb(theta: number, phi: number, p: FieldProfile) {
  return p.gain + 20 * Math.log10(Math.max(0.001, fieldAt(theta, phi, p)));
}

export function fieldCut(profile: FieldProfile, plane = 90) {
  return Array.from({ length: 361 }, (_, angle) => {
    const theta = Math.min(angle, 360 - angle) * radians;
    const magnitude = fieldAt(theta, (angle > 180 ? plane + 180 : plane) * radians, profile);
    return { angle, magnitude, db: profile.gain + 20 * Math.log10(Math.max(0.001, magnitude)) };
  });
}
