// Demonstration values from Fertiflex_Simulation.html. They are not farming
// advice. An empty `source` keeps the "Demo values" label on every screen.
export const DEFAULT_CROPS = {
  tomato: { name: 'Tomato', kc: [0.6, 1.15, 0.8], season: { n: 200, p: 100, k: 100 }, source: '' },
  chilli: { name: 'Chilli', kc: [0.6, 1.05, 0.85], season: { n: 120, p: 60, k: 60 }, source: '' },
}

// null means the farmer still has to enter it.
export const DEFAULT_SETTINGS = {
  timezone: 'Asia/Kolkata',
  efficiency: 0.9,
  basal: { n: 0.33, p: 0.5, k: 0.33 }, // share applied by hand before planting
  stageShare: [0.3, 0.4, 0.3],
  dosesPerStage: 8,
  stageDays: [30, 30, 60],
  rainHoldMm: 10,
  coldHoldC: 15,
  soilLimits: { n: [280, 560], p: [10, 25], k: [110, 280] }, // kg/ha: below is low, above is high
  location: null, // { lat, lon }
  tankLitres: null,
  pumpMlPerSec: { a: null, b: null },
  minDoseMl: null,
  stockA: { n: null }, // grams of nutrient per litre of stock
  stockB: { p: null, k: null },
}
