// The small nudge stops floating-point values like 0.35 (really 0.3499…) rounding down.
export const round1 = (x) => Math.round(x * 10 + 1e-9) / 10
