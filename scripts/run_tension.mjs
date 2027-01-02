#!/usr/bin/env node
/**
 * Compare news pressure with the Geopolitical Risk index.
 * Reports the result as it is: a poor match is not a failure of this command.
 */

import { readdirSync, readFileSync } from "node:fs";

import { runTensionBenchmark } from "../packages/core/src/index.ts";

const load = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const files = readdirSync(new URL("../data/benchmarks/", import.meta.url)).filter((f) => f.startsWith("tension_"));
const pct = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(0)}%`;
const verdict = (share, evidence) => `${(share * 100).toFixed(0)}% of shifted dates do as well | evidence: ${evidence}`;

for (const file of files) {
  const data = load(`../data/benchmarks/${file}`);
  const res = runTensionBenchmark(load(`../scenarios/${data.scenarioId}.json`), data);
  console.log(`=== News pressure vs ${data.series}: ${res.scenarioId} (${res.months[0]} to ${res.months.at(-1)}) ===`);
  console.log(`Level  : correlation ${res.levelCorrelation.toFixed(2)} | ${verdict(res.levelPlaceboShare, res.levelEvidence)}`);
  console.log(`Timing : index ${pct(res.eventRisePct)} around ${res.eventCount} events, ${pct(res.typicalRisePct)} around any month | ${verdict(res.timingPlaceboShare, res.timingEvidence)}`);
}
