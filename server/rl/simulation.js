import { ALL_INSTRUMENTS } from "../../src/data/instruments.js";
import {
  generatePriceChange, getHalfSpread, gaussRand, calcSlippage,
} from "../../src/utils/math.js";
import { checkMarketHours, isMarketActive } from "../../src/utils/marketHours.js";

const SECTOR_CORR = 0.35;

// Italian government bond IDs (tassazione agevolata 12.5%)
const GOV_IDS = new Set(
  ALL_INSTRUMENTS
    .filter(i => i.category === "Obbligazioni" && /^(BOT|BTP|CCT)/.test(i.id))
    .map(i => i.id)
);

function buildPrices() {
  const p = {};
  ALL_INSTRUMENTS.forEach(i => {
    const hs = getHalfSpread(i);
    p[i.id] = {
      current: i.price, bid: i.price * (1 - hs), ask: i.price * (1 + hs),
      prev: i.price, open: i.price, high: i.price, low: i.price, pctChange: 0,
    };
  });
  return p;
}

export class RLSimulation {
  constructor(options = {}) {
    this.initialCash  = options.initialCash  ?? 10_000;
    this.maxTicks     = options.maxTicks     ?? 2_600;   // ~5 trading days @ 1 step/min
    this.stepSeconds  = options.stepSeconds  ?? 60;
    this.reset();
  }

  reset() {
    this.prices      = buildPrices();
    this.simTime     = new Date("2025-01-02T09:00:00");
    this.marketStatus = checkMarketHours(this.simTime);
    this.sentiment   = 0;
    this.cash        = this.initialCash;
    this.portfolio   = {};   // { instrId: { qty, avgPrice } }
    this.tick        = 0;
    this.done        = false;
    return this.state;
  }

  get state() {
    const pricesSnap = {};
    ALL_INSTRUMENTS.forEach(i => {
      const p = this.prices[i.id];
      if (!p) return;
      pricesSnap[i.id] = {
        current:   +p.current.toFixed(4),
        bid:       +p.bid.toFixed(4),
        ask:       +p.ask.toFixed(4),
        pctChange: +p.pctChange.toFixed(4),
      };
    });
    const pv = this._portfolioValue();
    return {
      tick:           this.tick,
      simTime:        this.simTime.toISOString(),
      marketStatus:   this.marketStatus,
      sentiment:      +this.sentiment.toFixed(4),
      cash:           +this.cash.toFixed(2),
      portfolio:      this.portfolio,
      portfolioValue: +pv.toFixed(2),
      totalValue:     +(this.cash + pv).toFixed(2),
      prices:         pricesSnap,
      done:           this.done,
    };
  }

  step(action) {
    if (this.done) {
      return { state: this.state, reward: 0, done: true, info: { error: "episode done, call reset" } };
    }

    const prevTotal = this.cash + this._portfolioValue();
    let commission = 0;
    const info = {};

    // Execute trade if not hold and market is active
    if (action?.type && action.type !== "hold") {
      if (isMarketActive(this.marketStatus)) {
        const result = this._trade(action);
        commission = result.commission ?? 0;
        info.trade = result;
      } else {
        info.skipped = "market closed";
      }
    }

    // Advance simulation
    const nextTime = new Date(this.simTime.getTime() + this.stepSeconds * 1000);
    this.simTime = nextTime;
    this.marketStatus = checkMarketHours(nextTime);
    this.sentiment = Math.max(-3, Math.min(3, this.sentiment + gaussRand() * 0.3));

    if (isMarketActive(this.marketStatus)) this._updatePrices();

    this.tick++;

    const currTotal = this.cash + this._portfolioValue();
    if (this.tick >= this.maxTicks || currTotal < this.initialCash * 0.05) {
      this.done = true;
    }

    const reward = (currTotal - prevTotal - commission) / this.initialCash;
    return { state: this.state, reward: +reward.toFixed(6), done: this.done, info };
  }

  _portfolioValue() {
    return Object.entries(this.portfolio).reduce((sum, [id, pos]) => {
      return sum + pos.qty * (this.prices[id]?.current ?? 0);
    }, 0);
  }

  _trade({ type, instrId, qty }) {
    if (!instrId || !(qty > 0)) return { error: "invalid params" };
    const instr = ALL_INSTRUMENTS.find(i => i.id === instrId);
    if (!instr) return { error: `unknown instrument: ${instrId}` };
    const snap = this.prices[instrId];
    if (!snap) return { error: "no price data" };

    if (type === "buy") {
      const slip     = calcSlippage(instr, qty, snap.ask);
      const execPrice = snap.ask * (1 + slip);
      const cost     = qty * execPrice;
      const comm     = this._commission(cost);
      if (cost + comm > this.cash) {
        return { error: "insufficient cash", need: +(cost + comm).toFixed(2), have: +this.cash.toFixed(2) };
      }
      this.cash -= cost + comm;
      const pos = this.portfolio[instrId] ?? { qty: 0, avgPrice: 0 };
      pos.avgPrice = (pos.avgPrice * pos.qty + execPrice * qty) / (pos.qty + qty);
      pos.qty += qty;
      this.portfolio[instrId] = pos;
      return { ok: true, execPrice: +execPrice.toFixed(4), commission: +comm.toFixed(4), slippage: +slip.toFixed(6) };
    }

    if (type === "sell") {
      const pos = this.portfolio[instrId];
      if (!pos || pos.qty < qty) {
        return { error: "insufficient position", have: pos?.qty ?? 0, need: qty };
      }
      const slip      = calcSlippage(instr, qty, snap.bid);
      const execPrice = snap.bid * (1 - slip);
      const proceeds  = qty * execPrice;
      const comm      = this._commission(proceeds);
      const gain      = (execPrice - pos.avgPrice) * qty;
      const taxRate   = GOV_IDS.has(instrId) ? 0.125 : 0.26;
      const tax       = gain > 0 ? gain * taxRate : 0;
      this.cash += proceeds - comm - tax;
      pos.qty -= qty;
      if (pos.qty === 0) delete this.portfolio[instrId];
      else this.portfolio[instrId] = pos;
      return { ok: true, execPrice: +execPrice.toFixed(4), commission: +comm.toFixed(4), tax: +tax.toFixed(4), slippage: +slip.toFixed(6) };
    }

    return { error: `unknown trade type: ${type}` };
  }

  _commission(tradeValue) {
    if (tradeValue <= 500)    return 2.5;
    if (tradeValue <= 5_000)  return tradeValue * 0.005;
    if (tradeValue <= 50_000) return tradeValue * 0.003 + 10;
    return tradeValue * 0.001 + 110;
  }

  _updatePrices() {
    const isPreClose = this.marketStatus === "PRE-CHIUSURA";
    const rawChg = {};
    const sectorSum = {}, sectorCount = {};

    ALL_INSTRUMENTS.forEach(instr => {
      const effMod = isPreClose ? { volMult: 0.5 } : null;
      const chg = generatePriceChange(instr, this.sentiment, this.stepSeconds, effMod);
      rawChg[instr.id] = chg;
      if (instr.sector && instr.category === "Azioni") {
        sectorSum[instr.sector]   = (sectorSum[instr.sector]   ?? 0) + chg;
        sectorCount[instr.sector] = (sectorCount[instr.sector] ?? 0) + 1;
      }
    });

    const sectorAvg = {};
    Object.keys(sectorSum).forEach(s => { sectorAvg[s] = sectorSum[s] / sectorCount[s]; });

    ALL_INSTRUMENTS.forEach(instr => {
      const sectorPull = (instr.sector && sectorAvg[instr.sector] !== undefined)
        ? SECTOR_CORR * sectorAvg[instr.sector] : 0;
      const totalChg = rawChg[instr.id] + sectorPull;
      const oldP     = this.prices[instr.id].current;
      const newP     = Math.max(oldP * 0.5, oldP * (1 + totalChg));
      const hs       = getHalfSpread(instr, isPreClose ? 0.5 : 1);
      this.prices[instr.id] = {
        current: newP,
        bid:     newP * (1 - hs),
        ask:     newP * (1 + hs),
        prev:    oldP,
        open:    this.prices[instr.id].open,
        high:    Math.max(this.prices[instr.id].high, newP),
        low:     Math.min(this.prices[instr.id].low, newP),
        pctChange: (newP / this.prices[instr.id].open - 1) * 100,
      };
    });
  }
}
