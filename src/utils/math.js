// Typical daily traded volume in EUR for an instrument.
// Used by slippage, NPC flow normalization, and UI display.
export function getTypicalDailyVolume(instrument) {
  if (!instrument) return 5_000_000;
  const cat  = instrument.category || "";
  const type = instrument.type     || "";
  if (cat === "Fondi")          return Infinity;     // NAV fisso, nessun impatto
  if (cat === "ETF/ETC")        return 20_000_000;
  if (cat === "Obbligazioni")   return 2_000_000;
  if (cat === "Derivati")       return type === "Future" ? 100_000_000 : 500_000;
  const tier = instrument.liquidityTier || 2;
  return tier === 1 ? 50_000_000 : tier === 2 ? 5_000_000 : 1_000_000;
}

// Slippage coefficient by category/tier (square-root market-impact model)
const SLIPPAGE_K = {
  etf:    0.002,
  bond:   0.005,
  future: 0.001,
  option: 0.010,
  tier1:  0.003,
  tier2:  0.005,
  tier3:  0.008,
};

// Square-root market-impact slippage model.
// Returns slippage as a decimal fraction to apply on top of bid/ask.
// Buy orders: execPrice = ask * (1 + slippage); sell: bid * (1 - slippage).
export function calcSlippage(instrument, qty, price) {
  if (!instrument) return 0;
  const tradeValue = qty * price;
  const cat  = instrument.category || "";
  const type = instrument.type     || "";
  if (cat === "Fondi") return 0;

  const dailyVol = getTypicalDailyVolume(instrument);
  let k;
  if      (cat === "ETF/ETC")      k = SLIPPAGE_K.etf;
  else if (cat === "Obbligazioni") k = SLIPPAGE_K.bond;
  else if (cat === "Derivati")     k = type === "Future" ? SLIPPAGE_K.future : SLIPPAGE_K.option;
  else {
    const tier = instrument.liquidityTier || 2;
    k = tier === 1 ? SLIPPAGE_K.tier1 : tier === 3 ? SLIPPAGE_K.tier3 : SLIPPAGE_K.tier2;
  }
  return Math.min(0.03, k * Math.sqrt(tradeValue / dailyVol));
}

// Returns bid-ask half-spread as a decimal fraction for a given instrument.
// Spread widens up to 3x during high volatility events.
export function getHalfSpread(instrument, volMult = 1) {
  let bps;
  if (instrument.category === "Derivati") {
    bps = instrument.type === "Future" ? 3 : 200;
  } else if (instrument.category === "Obbligazioni") {
    const r = instrument.rating || "";
    bps = /^(AAA|AA|A)/.test(r) ? 10 : /^BBB/.test(r) ? 30 : 70;
  } else if (instrument.category === "ETF/ETC") {
    bps = 5;
  } else if (instrument.category === "Fondi") {
    bps = 0;
  } else {
    const tier = instrument.liquidityTier || 2;
    bps = tier === 1 ? 4 : tier === 2 ? 20 : 55;
  }
  const effective = bps * Math.max(1, Math.min(3, volMult));
  return effective / 20000; // bps / 10000 / 2
}

export function gaussRand() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// Annual base volatility by category/liquidityTier (used in GBM price simulation)
// Stocks: smaller/less-liquid tiers carry higher idiosyncratic risk
function getBaseVol(instrument) {
  const cat = instrument?.category || "";
  if (cat === "Obbligazioni") return 0.03;
  if (cat === "ETF/ETC")      return 0.12;
  if (cat === "Fondi")        return 0.06;
  if (cat === "Derivati")     return 0.40;
  // Azioni — differenziata per tier di liquidità
  const tier = instrument?.liquidityTier || 2;
  return tier === 1 ? 0.18   // FTSE MIB: blue chip liquide, vol ~18%
       : tier === 3 ? 0.35   // STAR:     small cap illiquide, vol ~35%
       : 0.25;                // Mid Cap:  vol ~25%
}

export function generatePriceChange(instrument, marketSentiment, deltaTime, eventMod = null) {
  const beta = instrument.beta || 1.0;
  const baseVol = getBaseVol(instrument);

  const volMult = eventMod?.volMult ?? 1;
  const eventDrift = eventMod?.drift ?? 0;
  const sigma = baseVol * volMult;

  const dtYears = deltaTime / (365 * 24 * 3600);
  const drift = (0.06 * beta - 0.5 * sigma * sigma + eventDrift) * dtYears;
  const shock = sigma * Math.sqrt(dtYears) * gaussRand();
  const marketEffect = marketSentiment * 0.002 * beta;
  return Math.exp(drift + shock + marketEffect) - 1;
}
