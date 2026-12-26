// Picks the points for the loop closure drawing on the homepage from two KITTI-format trajectory files (12 numbers
// per line, a 3x4 pose). Both files are sampled at the same pose numbers, first and last included, seen from above.
// The full files stay in the SLAM project; only the sampled JSON is kept here.
// Usage: node scripts/sample-trajectories.mjs <odometry.txt> <loop-closed.txt> [points]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [odometryFile, loopFile, pointsArg = '400'] = process.argv.slice(2);
if (!odometryFile || !loopFile) {
  console.error('Usage: node scripts/sample-trajectories.mjs <odometry.txt> <loop-closed.txt> [points]');
  process.exit(1);
}
const read = (file) =>
  readFileSync(file, 'utf8').trim().split('\n').map((line, i) => {
    const v = line.trim().split(/\s+/).map(Number);
    if (v.length !== 12 || !v.every(Number.isFinite)) throw new Error(`${file}:${i + 1} is not a 3x4 pose`);
    return [v[3], v[7]]; // x forward, y left, in meters
  });
const odometry = read(odometryFile);
const loopClosed = read(loopFile);
if (odometry.length !== loopClosed.length) throw new Error(`pose counts differ: ${odometry.length} and ${loopClosed.length}`);

const poses = odometry.length;
const n = Number(pointsArg);
if (!Number.isInteger(n) || n < 2 || n > poses) throw new Error(`points must be a whole number from 2 to ${poses}`);
const index = Array.from({ length: n }, (_, i) => Math.round((i * (poses - 1)) / (n - 1)));
const pick = (path) => index.map((i) => path[i].map((v) => Math.round(v * 10) / 10));

const out = join(new URL('..', import.meta.url).pathname, 'src/data/trajectory-00.json');
const text = JSON.stringify({ sequence: '00', unit: 'm', poses, index, odometry: pick(odometry), loopClosed: pick(loopClosed) }) + '\n';
writeFileSync(out, text);
console.log(`${n} of ${poses} poses, ${(text.length / 1000).toFixed(1)} KB → src/data/trajectory-00.json`);
