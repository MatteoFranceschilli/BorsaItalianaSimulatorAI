// Italian "regime amministrato" tax rules
// Government bonds (D.Lgs 239/96) → 12.5%
// Everything else → 26%

const GOV_BOND_PREFIXES = ["BOT", "BTP", "CCT", "CTZ", "BTPI"];
const GOV_BOND_ETF_IDS  = new Set(["XBTP", "VGOV"]);

export function getTaxRate(instrId) {
  if (!instrId) return 0.26;
  if (GOV_BOND_ETF_IDS.has(instrId)) return 0.125;
  if (GOV_BOND_PREFIXES.some(p => instrId.startsWith(p))) return 0.125;
  return 0.26;
}

export function calcTax(gain, instrId) {
  if (gain <= 0) return 0;
  return gain * getTaxRate(instrId);
}

// ── Commission rules by asset category ──────────────────────────────────────
// Modelled after mid-tier Italian online brokers (Directa SIM / Fineco hybrid)

const STOCK_RULES = {
  min: 3.95,
  tiers: [
    { limit: 5_000,    rate: 0.0019 }, // 0.19% fino a €5k
    { limit: 25_000,   rate: 0.0010 }, // 0.10% €5k–€25k
    { limit: Infinity, rate: 0.0005 }, // 0.05% oltre €25k
  ],
};

const ETF_RULES = {
  min: 2.50,
  tiers: [
    { limit: 10_000,   rate: 0.0010 },
    { limit: Infinity, rate: 0.0005 },
  ],
};

const BOND_RULES = {
  min: 5.00,
  tiers: [
    { limit: 10_000,   rate: 0.0020 }, // 0.20% fino a €10k
    { limit: Infinity, rate: 0.0010 }, // 0.10% oltre €10k
  ],
};

// Fondi: nessuna commissione di negoziazione (si paga solo il TER annuo)
const FUND_RULES = { min: 0, tiers: [{ limit: Infinity, rate: 0 }] };

// Derivati: commissione fissa per contratto (non sul controvalore)
const FUTURE_PER_CONTRACT  = 5.00;
const OPTION_PER_CONTRACT  = 2.50;
const WARRANT_PER_CONTRACT = 2.50;

function calcTieredCommission(tradeValue, rule) {
  let commission = 0;
  let prev = 0;
  for (const tier of rule.tiers) {
    const slice = Math.min(tradeValue, tier.limit) - prev;
    if (slice <= 0) break;
    commission += slice * tier.rate;
    prev = tier.limit;
    if (prev >= tradeValue) break;
  }
  return Math.max(rule.min, commission);
}

/**
 * @param {number} tradeValue  - prezzo × quantità
 * @param {object|null} instr  - oggetto strumento completo (o null per fallback)
 * @param {number} qty         - quantità (per derivati: numero contratti)
 */
export function calcCommission(tradeValue, instr = null, qty = 1) {
  if (!instr) return Math.max(3.95, tradeValue * 0.0019); // fallback sicuro

  const cat  = instr.category || "";
  const type = instr.type     || "";

  if (cat === "Fondi")   return calcTieredCommission(tradeValue, FUND_RULES);
  if (cat === "ETF/ETC") return calcTieredCommission(tradeValue, ETF_RULES);

  if (cat === "Obbligazioni") return calcTieredCommission(tradeValue, BOND_RULES);

  if (cat === "Derivati") {
    if (type === "Future")  return FUTURE_PER_CONTRACT  * qty;
    if (type === "Warrant") return WARRANT_PER_CONTRACT * qty;
    return OPTION_PER_CONTRACT * qty; // Option
  }

  // Azioni (default)
  return calcTieredCommission(tradeValue, STOCK_RULES);
}
