import { Router } from "express";
import path from "path";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { RLSimulation } from "./simulation.js";
import { ReplayBuffer } from "./replayBuffer.js";
import { CheckpointManager } from "./checkpoints.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RL_PATH = process.env.RL_PATH || path.join(process.cwd(), "RL");

// ── Singleton session (one environment at a time) ─────────────────────────────
let sim = null;
const replay     = new ReplayBuffer(path.join(RL_PATH, "replay"));
const checkpoints = new CheckpointManager(path.join(RL_PATH, "checkpoints"));

const router = Router();

// ── A1: GET /api/rl/state ─────────────────────────────────────────────────────
// Returns current market + portfolio state for the active RL session.
router.get("/state", (req, res) => {
  if (!sim) return res.status(404).json({ error: "no active session, call POST /api/rl/reset first" });
  res.json(sim.state);
});

// ── POST /api/rl/reset ────────────────────────────────────────────────────────
// Initialises (or re-initialises) the RL episode.
// Body (all optional): { initialCash, maxTicks, stepSeconds }
router.post("/reset", (req, res) => {
  const { initialCash, maxTicks, stepSeconds } = req.body ?? {};
  sim = new RLSimulation({ initialCash, maxTicks, stepSeconds });
  res.json({ ok: true, state: sim.state });
});

// ── A2 + A3: POST /api/rl/step ───────────────────────────────────────────────
// Executes one action and advances the simulation by stepSeconds.
// Body: { type: "buy"|"sell"|"hold", instrId?: string, qty?: number }
// Response: { state, reward, done, info }
// The experience (s, a, r, s2, done) is automatically added to the replay buffer.
router.post("/step", (req, res) => {
  if (!sim) return res.status(400).json({ error: "no active session" });

  const stateBefore = sim.state;
  const action = req.body ?? {};

  const { state, reward, done, info } = sim.step(action);

  // Auto-push to replay buffer
  replay.push({ s: stateBefore, a: action, r: reward, s2: state, done });

  res.json({ state, reward, done, info });
});

// ── Replay buffer endpoints (A4) ──────────────────────────────────────────────

// GET /api/rl/replay — buffer info
router.get("/replay", (req, res) => {
  res.json(replay.info());
});

// POST /api/rl/replay/experiences — manually push one or more experiences
// Body: experience object OR array of experience objects
router.post("/replay/experiences", (req, res) => {
  const body = req.body;
  if (Array.isArray(body)) {
    replay.pushBatch(body);
    res.json({ ok: true, pushed: body.length });
  } else {
    replay.push(body);
    res.json({ ok: true, pushed: 1 });
  }
});

// GET /api/rl/replay/sample?n=32 — sample a random mini-batch
router.get("/replay/sample", (req, res) => {
  const n = Math.min(Math.max(1, parseInt(req.query.n ?? "32", 10)), 1024);
  if (replay.size === 0) return res.status(404).json({ error: "buffer empty" });
  res.json({ batch: replay.sample(n), size: replay.size });
});

// DELETE /api/rl/replay — clear the replay buffer
router.delete("/replay", (req, res) => {
  replay.clear();
  res.json({ ok: true });
});

// ── Checkpoint endpoints (A5) ─────────────────────────────────────────────────

// GET /api/rl/checkpoints — list saved checkpoints
router.get("/checkpoints", (req, res) => {
  res.json({ checkpoints: checkpoints.list(), info: checkpoints.info() });
});

// POST /api/rl/checkpoints/:name — save a checkpoint
// Body: any JSON object (model weights, hyperparams, etc.)
router.post("/checkpoints/:name", (req, res) => {
  try {
    const meta = checkpoints.save(req.params.name, req.body);
    res.json({ ok: true, ...meta });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// GET /api/rl/checkpoints/:name — load a checkpoint
router.get("/checkpoints/:name", (req, res) => {
  const data = checkpoints.load(req.params.name);
  if (!data) return res.status(404).json({ error: "checkpoint not found" });
  res.json(data);
});

// DELETE /api/rl/checkpoints/:name — delete a checkpoint
router.delete("/checkpoints/:name", (req, res) => {
  const deleted = checkpoints.delete(req.params.name);
  if (!deleted) return res.status(404).json({ error: "checkpoint not found" });
  res.json({ ok: true });
});

// ── A6: GET /api/rl/spec — OpenAPI spec ──────────────────────────────────────
router.get("/spec", (req, res) => {
  const yaml = readFileSync(path.join(__dirname, "openapi.yaml"), "utf8");
  res.type("text/yaml").send(yaml);
});

export default router;
