#!/usr/bin/env node
/**
 * Strategy Game-Mod Auto-Match CLI (v1.3 Route B).
 *
 * Runs a deterministic multi-turn AI-vs-AI match using SimulationSession,
 * built-in BotPolicy agents (SwingProxyBot vs WeakestDimensionBot), and
 * dynamic scenario threshold triggers.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  SwingProxyBot,
  WeakestDimensionBot,
  runAutoMatch,
} from "../packages/core/src/index.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

const scenarioArg = process.argv[2] || "scenarios/game_mod_template.json";
const turns = Number(process.argv[3] || 5);
const seed = Number(process.argv[4] || 2026);

const scenario = JSON.parse(readFileSync(resolve(repoRoot, scenarioArg), "utf8"));
const summary = runAutoMatch(scenario, SwingProxyBot, WeakestDimensionBot, turns, {
  seed,
  daysPerTurn: 30,
});

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(summary, null, 2));
  process.exit(0);
}

console.log(`=== Auto-Match Sandbox: ${scenario.name} ===`);
console.log(
  `Side A (${scenario.sideA.short}): ${summary.policyA}  vs  Side B (${scenario.sideB.short}): ${summary.policyB} | Turns=${turns} | Seed=${seed}`
);
console.log(
  `Spread (A - B): ${summary.initialSpread >= 0 ? "+" : ""}${summary.initialSpread.toFixed(2)} -> ${summary.finalSpread >= 0 ? "+" : ""}${summary.finalSpread.toFixed(2)} | From play: ${summary.gain >= 0 ? "+" : ""}${summary.gain.toFixed(2)} | Winner: ${summary.winner}`
);
console.log(
  `Fired Triggers: ${summary.firedTriggers.length > 0 ? summary.firedTriggers.join(", ") : "(none)"}`
);
console.log("");
for (const tr of summary.turnResults) {
  const spread = tr.snapshot.totalAbsA - tr.snapshot.totalAbsB;
  const trgTag = tr.firedTriggers.length > 0 ? `  [TRIGGER: ${tr.firedTriggers.join(",")}]` : "";
  console.log(
    `Turn ${tr.turn} (${tr.date}): A=${tr.snapshot.totalAbsA.toFixed(1)} B=${tr.snapshot.totalAbsB.toFixed(1)} (Spread ${spread >= 0 ? "+" : ""}${spread.toFixed(2)})${trgTag}`
  );
}
