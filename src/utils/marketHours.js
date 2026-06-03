// Festività di Borsa Italiana (Euronext Milan) — mercato chiuso tutto il giorno
// Good Friday e Easter Monday calcolati per ciascun anno
const HOLIDAYS = new Set([
  // 2025
  "2025-01-01", // Capodanno
  "2025-04-18", // Venerdì Santo
  "2025-04-21", // Lunedì di Pasqua
  "2025-05-01", // Festa del Lavoro
  "2025-12-24", // Vigilia di Natale
  "2025-12-25", // Natale
  "2025-12-26", // Santo Stefano
  // 2026
  "2026-01-01",
  "2026-04-03", // Venerdì Santo
  "2026-04-06", // Lunedì di Pasqua
  "2026-05-01",
  "2026-12-24",
  "2026-12-25",
  "2026-12-26",
  // 2027
  "2027-01-01",
  "2027-03-26", // Venerdì Santo
  "2027-03-29", // Lunedì di Pasqua
  "2027-05-03",
  "2027-12-24",
  "2027-12-27",
]);

function toKey(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// Orari ufficiali Borsa Italiana (Euronext Milan) — azioni e ETF
// PRE-APERTURA  08:00–09:00  asta di apertura (ordini accodati, nessuna esecuzione)
// APERTO        09:00–17:25  mercato continuo (esecuzione immediata)
// PRE-CHIUSURA  17:25–17:35  asta di chiusura (solo ordini limite al prezzo di chiusura)
// CHIUSO        altrimenti
export function checkMarketHours(dt) {
  const dow = dt.getDay();
  if (dow === 0 || dow === 6) return "CHIUSO";
  if (HOLIDAYS.has(toKey(dt))) return "CHIUSO";

  const mins = dt.getHours() * 60 + dt.getMinutes();
  if (mins < 8 * 60)         return "CHIUSO";
  if (mins < 9 * 60)         return "PRE-APERTURA";
  if (mins < 17 * 60 + 25)   return "APERTO";
  if (mins < 17 * 60 + 35)   return "PRE-CHIUSURA";
  return "CHIUSO";
}

// Restituisce true se il mercato è attivo (prezzi si muovono)
export function isMarketActive(status) {
  return status === "APERTO" || status === "PRE-CHIUSURA";
}
