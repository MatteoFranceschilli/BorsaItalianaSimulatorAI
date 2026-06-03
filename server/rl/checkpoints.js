import fs from "fs";
import path from "path";

const MAX_TOTAL_BYTES = 10 * 1024 ** 3; // 10 GB hard limit
const DEFAULT_MAX_COUNT = 5;

// Manages model checkpoint files with count + size-based rotation.
// Each checkpoint is a JSON file: {name}.json in the checkpoints directory.
export class CheckpointManager {
  constructor(checkpointsPath, maxCount = DEFAULT_MAX_COUNT) {
    this.dir      = checkpointsPath;
    this.maxCount = maxCount;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  list() {
    return fs.readdirSync(this.dir)
      .filter(f => f.endsWith(".json"))
      .map(f => {
        const full = path.join(this.dir, f);
        const stat = fs.statSync(full);
        return { name: path.basename(f, ".json"), savedAt: stat.mtime.toISOString(), sizeBytes: stat.size };
      })
      .sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
  }

  save(name, data) {
    if (!/^[\w\-\.]+$/.test(name)) throw new Error("invalid checkpoint name");
    const file = path.join(this.dir, `${name}.json`);
    fs.writeFileSync(file, JSON.stringify(data), "utf8");
    this._rotate();
    return { name, savedAt: new Date().toISOString(), sizeBytes: fs.statSync(file).size };
  }

  load(name) {
    const file = path.join(this.dir, `${name}.json`);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  }

  delete(name) {
    const file = path.join(this.dir, `${name}.json`);
    if (!fs.existsSync(file)) return false;
    fs.unlinkSync(file);
    return true;
  }

  // Enforce maxCount and 10 GB total limit by deleting oldest first.
  _rotate() {
    let entries = this.list(); // sorted newest-first

    // Delete oldest beyond maxCount
    while (entries.length > this.maxCount) {
      const oldest = entries.pop();
      fs.unlinkSync(path.join(this.dir, `${oldest.name}.json`));
    }

    // Delete oldest until under total size limit
    entries = this.list();
    let total = entries.reduce((s, e) => s + e.sizeBytes, 0);
    while (total > MAX_TOTAL_BYTES && entries.length > 1) {
      const oldest = entries.pop();
      fs.unlinkSync(path.join(this.dir, `${oldest.name}.json`));
      total -= oldest.sizeBytes;
    }
  }

  info() {
    const entries = this.list();
    const totalBytes = entries.reduce((s, e) => s + e.sizeBytes, 0);
    return {
      count:      entries.length,
      maxCount:   this.maxCount,
      totalBytes,
      totalMB:    +(totalBytes / 1_048_576).toFixed(2),
      limitGB:    10,
    };
  }
}
