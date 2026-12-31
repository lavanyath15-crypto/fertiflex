import { round1 } from './round.js'

// The sensor reads high when dry and low when wet. A value far outside its
// calibration means it is unplugged or broken, so there is no usable reading.
const TOLERANCE = 0.1
// The ends of the 0-4095 scale mean a broken wire, whatever the calibration says.
const LOWEST = 50
const HIGHEST = 4045

export function moisturePercent(raw, dry, wet) {
  if (raw == null || raw < LOWEST || raw > HIGHEST) return null
  const share = (raw - dry) / (wet - dry)
  if (!(share >= -TOLERANCE && share <= 1 + TOLERANCE)) return null
  return Math.round(Math.min(1, Math.max(0, share)) * 100)
}

// 1 mm of water over 1 m2 is 1 litre.
export function waterNeed({ et0, kc, rain, efficiency, areaM2, litresToday }) {
  const etc = et0 * kc
  const net = Math.max(0, etc - rain)
  const gross = net / efficiency
  return { etc, net, gross, litres: round1(Math.max(0, gross * areaM2 - litresToday)) }
}
