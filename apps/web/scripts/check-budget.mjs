// Fails the build when a page's first-load JS (gzipped) exceeds its budget.
// Measures what a browser actually downloads: boots `next start`, fetches each
// page, and sums every <script src> it references. Run after `next build`.
import { spawn } from "node:child_process";
import { gzipSync } from "node:zlib";

const PORT = Number(process.env.BUDGET_PORT ?? 3100);
const BASE = `http://127.0.0.1:${PORT}`;
// KB gzipped. The shared React/Next runtime is most of this; keep page code lean.
const BUDGETS = JSON.parse(process.env.BUDGETS ?? '{"/": 190, "/login": 190}');

const server = spawn("pnpm", ["exec", "next", "start", "-p", String(PORT)], { stdio: "ignore", detached: true });
const stop = () => {
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {}
};

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("next start did not come up");
}

let failed = false;
try {
  await waitUp();
  for (const [route, budgetKb] of Object.entries(BUDGETS)) {
    const html = await (await fetch(BASE + route)).text();
    const srcs = [...new Set([...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]))];
    if (srcs.length === 0) throw new Error(`${route}: found no scripts — the check itself is broken`);
    let total = 0;
    for (const src of srcs) total += gzipSync(Buffer.from(await (await fetch(new URL(src, BASE))).arrayBuffer())).length;
    const kb = total / 1024;
    const ok = kb <= budgetKb;
    failed ||= !ok;
    console.log(`${ok ? "ok  " : "FAIL"} ${route.padEnd(10)} ${kb.toFixed(1).padStart(6)} KB / ${budgetKb} KB  (${srcs.length} scripts)`);
  }
} catch (err) {
  console.error(err.message);
  failed = true;
} finally {
  stop();
}
process.exit(failed ? 1 : 0);
