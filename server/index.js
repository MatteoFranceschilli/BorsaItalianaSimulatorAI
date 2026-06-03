import "dotenv/config";
import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import rlRoutes from "./rl/routes.js";

const app = express();
const PORT = process.env.PORT || 3001;
const SAVES_PATH = process.env.SAVES_PATH || path.join(process.cwd(), "Salvataggi");

fs.mkdirSync(SAVES_PATH, { recursive: true });

app.use(cors({
  origin: [
    "http://localhost:5173",
    "http://localhost:4173",
    "https://matteofranceschilli.github.io",
  ],
}));
app.use(express.json({ limit: "10mb" }));
app.use("/api/rl", rlRoutes);

function clientFile(clientKey) {
  return path.join(SAVES_PATH, `${clientKey}.json`);
}

function readSaves(clientKey) {
  const file = clientFile(clientKey);
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function writeSaves(clientKey, saves) {
  fs.writeFileSync(clientFile(clientKey), JSON.stringify(saves, null, 2), "utf8");
}

// Elenco salvataggi per client (max 10, ordinati per data decrescente)
app.get("/api/saves", (req, res) => {
  const { clientKey } = req.query;
  if (!clientKey) return res.status(400).json({ error: "clientKey required" });
  try {
    const saves = readSaves(clientKey);
    const list = Object.values(saves)
      .sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt))
      .slice(0, 10)
      .map(({ saveId, ...s }) => ({ ...s, id: saveId }));
    res.json(list);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Carica salvataggio singolo
app.get("/api/saves/:id", (req, res) => {
  const { clientKey } = req.query;
  if (!clientKey) return res.status(400).json({ error: "clientKey required" });
  try {
    const saves = readSaves(clientKey);
    const save = saves[req.params.id];
    if (!save) return res.status(404).json({ error: "not found" });
    const { saveId, ...s } = save;
    res.json({ ...s, id: saveId });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Crea / aggiorna salvataggio (upsert)
app.post("/api/saves", (req, res) => {
  const { saveId, clientKey, ...data } = req.body;
  if (!saveId || !clientKey) return res.status(400).json({ error: "saveId e clientKey obbligatori" });
  try {
    const saves = readSaves(clientKey);
    saves[saveId] = { saveId, clientKey, ...data };
    writeSaves(clientKey, saves);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Elimina salvataggio
app.delete("/api/saves/:id", (req, res) => {
  const { clientKey } = req.query;
  if (!clientKey) return res.status(400).json({ error: "clientKey required" });
  try {
    const saves = readSaves(clientKey);
    delete saves[req.params.id];
    writeSaves(clientKey, saves);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`Server avviato su porta ${PORT}`);
  console.log(`Salvataggi in: ${SAVES_PATH}`);
});
