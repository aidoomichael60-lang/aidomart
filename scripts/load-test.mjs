import { performance } from 'node:perf_hooks';

function parseArg(name, fallback) {
  const prefix = `--${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
}

const baseUrl = parseArg('base-url', 'http://127.0.0.1:3000').replace(/\/+$/, '');
const stages = parseArg('stages', '10,100,1000')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0 && n <= 2000);
const paths = parseArg(
  'paths',
  '/api/marketplace/home,/api/marketplace/products,/api/marketplace/categories'
)
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);
const maxPerWave = Math.max(10, Math.min(2000, Number(parseArg('max-in-flight', '200')) || 200));

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function runStage(totalRequests) {
  const latencies = [];
  let okCount = 0;
  let failCount = 0;
  let cacheHits = 0;
  let cacheMisses = 0;
  const statusCounts = new Map();

  const stageStart = performance.now();
  let nextIdx = 0;
  const workerCount = Math.min(totalRequests, maxPerWave);

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) break;
      const targetPath = paths[idx % paths.length];
      const reqStart = performance.now();
      try {
        const res = await fetch(`${baseUrl}${targetPath}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(15000),
        });
        await res.arrayBuffer();
        const ms = performance.now() - reqStart;
        latencies.push(ms);
        statusCounts.set(res.status, (statusCounts.get(res.status) || 0) + 1);
        const cacheHeader = (res.headers.get('x-cache') || '').toUpperCase();
        if (cacheHeader === 'HIT') cacheHits += 1;
        else if (cacheHeader === 'MISS') cacheMisses += 1;
        if (res.ok) okCount += 1;
        else failCount += 1;
      } catch {
        latencies.push(performance.now() - reqStart);
        failCount += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  const elapsedSec = Math.max(0.001, (performance.now() - stageStart) / 1000);
  latencies.sort((a, b) => a - b);

  const avg =
    latencies.length > 0 ? latencies.reduce((sum, v) => sum + v, 0) / latencies.length : 0;
  const errorRate = ((failCount / totalRequests) * 100).toFixed(1);
  const statuses = Array.from(statusCounts.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([code, count]) => `${code}:${count}`)
    .join(' ');

  console.log(
    `[Stage ${String(totalRequests).padStart(4)} req | ${String(workerCount).padStart(3)} concurrent] ` +
      `RPS=${(totalRequests / elapsedSec).toFixed(1)} | ` +
      `avg=${avg.toFixed(1)}ms p50=${percentile(latencies, 50).toFixed(1)}ms ` +
      `p95=${percentile(latencies, 95).toFixed(1)}ms p99=${percentile(latencies, 99).toFixed(1)}ms | ` +
      `ok=${okCount} fail=${failCount} (${errorRate}%) | ` +
      `cache HIT=${cacheHits} MISS=${cacheMisses} | ${statuses || 'ERR'}`
  );

  return { totalRequests, okCount, failCount };
}

async function main() {
  console.log(`AIDOOMART Load Test -> ${baseUrl}`);
  console.log(`Endpoints: ${paths.join(', ')}`);
  console.log(`Stages: ${stages.join(' -> ')}`);
  console.log('---');

  // Warm-up call so initial route compile doesn't skew stage 1
  for (const p of paths) {
    await fetch(`${baseUrl}${p}`, { signal: AbortSignal.timeout(10000) }).catch(() => {});
  }

  let totalFail = 0;
  for (const stage of stages) {
    const res = await runStage(stage);
    totalFail += res.failCount;
  }
  console.log('---');
  console.log(totalFail === 0 ? 'LOAD_TEST_PASS (0 errors)' : `LOAD_TEST_DONE (${totalFail} errors)`);
  if (totalFail > 0) {
    process.exitCode = 1;
  }
}

void main();
