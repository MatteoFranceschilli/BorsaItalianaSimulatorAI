import fs from "fs";
import path from "path";

// Disk-backed circular experience replay buffer (JSONL format).
// Writes are append-only (fast). When the file grows to 2× capacity,
// a streaming compaction keeps only the latest `capacity` entries.
export class ReplayBuffer {
  constructor(bufferPath, capacity = 100_000) {
    this.bufferPath = bufferPath;
    this.capacity   = capacity;
    this.dataFile   = path.join(bufferPath, "buffer.jsonl");
    this.metaFile   = path.join(bufferPath, "meta.json");
    fs.mkdirSync(bufferPath, { recursive: true });
    this._meta = this._loadMeta();
  }

  _loadMeta() {
    try { return JSON.parse(fs.readFileSync(this.metaFile, "utf8")); }
    catch { return { count: 0 }; }
  }

  _saveMeta() {
    fs.writeFileSync(this.metaFile, JSON.stringify(this._meta), "utf8");
  }

  get size() { return this._meta.count; }

  push(experience) {
    fs.appendFileSync(this.dataFile, JSON.stringify(experience) + "\n", "utf8");
    this._meta.count++;
    if (this._meta.count % 500 === 0) {
      this._saveMeta();
      if (this._meta.count >= this.capacity * 2) this._compact();
    }
  }

  pushBatch(experiences) {
    if (!experiences.length) return;
    const blob = experiences.map(e => JSON.stringify(e)).join("\n") + "\n";
    fs.appendFileSync(this.dataFile, blob, "utf8");
    this._meta.count += experiences.length;
    this._saveMeta();
    if (this._meta.count >= this.capacity * 2) this._compact();
  }

  // Stream-based compaction: keeps only the last `capacity` lines.
  // Runs synchronously to avoid concurrent push races.
  _compact() {
    if (!fs.existsSync(this.dataFile)) return;
    const lines = fs.readFileSync(this.dataFile, "utf8")
      .split("\n")
      .filter(l => l.trim().length > 0);
    const kept = lines.slice(-this.capacity);
    fs.writeFileSync(this.dataFile, kept.join("\n") + "\n", "utf8");
    this._meta.count = kept.length;
    this._saveMeta();
  }

  // Returns `n` random experiences. Loads the full file in memory;
  // for very large files (>500 MB) consider calling compact() first.
  sample(n) {
    if (!fs.existsSync(this.dataFile)) return [];
    const lines = fs.readFileSync(this.dataFile, "utf8")
      .split("\n")
      .filter(l => l.trim().length > 0);
    if (lines.length === 0) return [];
    const result = [];
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(Math.random() * lines.length);
      try { result.push(JSON.parse(lines[idx])); } catch { /* skip corrupt line */ }
    }
    return result;
  }

  info() {
    const fileSize = fs.existsSync(this.dataFile)
      ? fs.statSync(this.dataFile).size : 0;
    return {
      count:         this._meta.count,
      capacity:      this.capacity,
      fileSizeBytes: fileSize,
      fileSizeMB:    +(fileSize / 1_048_576).toFixed(2),
    };
  }

  clear() {
    if (fs.existsSync(this.dataFile)) fs.unlinkSync(this.dataFile);
    this._meta = { count: 0 };
    this._saveMeta();
  }
}
