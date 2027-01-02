#!/usr/bin/env node
/**
 * Candidate News Impact Previewer (v2.1).
 *
 * Uses the exact TypeScript core engine (`evaluateScenarioAt`, `injectEvent`) to
 * simulate merging each L2+ candidate event from `data/news/latest_candidates.json`
 * into `scenarios/us_cn_2022_2026.json`, computing exact score deltas and contagion
 * effects for human-in-the-loop PR review.
 *
 * Flags:
 *   --markdown   Emit a GitHub PR-ready Markdown impact preview report
 *   --json       Emit structured JSON impact preview
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { evaluateScenarioAt, injectEvent } from "../packages/core/src/index.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

const candidatesPath = resolve(repoRoot, "data/news/latest_candidates.json");
const scenarioPath = resolve(repoRoot, "scenarios/us_cn_2022_2026.json");

const payload = JSON.parse(readFileSync(candidatesPath, "utf8"));
const baseScenario = JSON.parse(readFileSync(scenarioPath, "utf8"));
// Score the baseline on the same date, so that decay and trend are not counted as news impact.
const baselineAt = (asOf) =>
  evaluateScenarioAt(baseScenario, baseScenario.events.length - 1, { asOf });

const previews = [];
let combinedScenario = baseScenario;

for (const item of payload.candidates ?? []) {
  const ev = item.event;
  const singleScenario = injectEvent(baseScenario, ev);
  const singleSnap = evaluateScenarioAt(singleScenario, singleScenario.events.length - 1);
  const baseSnap = baselineAt(singleSnap.event.date);
  combinedScenario = injectEvent(combinedScenario, ev);

  previews.push({
    id: ev.id,
    date: ev.date,
    title: ev.title,
    level: ev.level,
    regime: ev.regime,
    cred: ev.cred,
    scorerMode: item.scorerMode,
    requiresManualReview: item.requiresManualReview,
    reviewWarning: item.reviewWarning,
    directionStatus: item.directionStatus ?? "determined",
    deltaAbsA: Number((singleSnap.totalAbsA - baseSnap.totalAbsA).toFixed(3)),
    deltaAbsB: Number((singleSnap.totalAbsB - baseSnap.totalAbsB).toFixed(3)),
    deltaSpread: Number(
      (singleSnap.totalAbsA - singleSnap.totalAbsB - (baseSnap.totalAbsA - baseSnap.totalAbsB)).toFixed(3)
    ),
    contagionCount: (singleSnap.breakdown.contagionEvents ?? []).length,
  });
}

const combinedSnap = evaluateScenarioAt(combinedScenario, combinedScenario.events.length - 1);
const baseSnap = baselineAt(combinedSnap.event.date);
const report = {
  generatedAt: payload.generatedAt,
  scorerEngine: payload.scorerEngine,
  candidateCount: previews.length,
  l1DigestCount: payload.l1DigestCount ?? 0,
  baseline: {
    totalAbsA: Number(baseSnap.totalAbsA.toFixed(2)),
    totalAbsB: Number(baseSnap.totalAbsB.toFixed(2)),
    spread: Number((baseSnap.totalAbsA - baseSnap.totalAbsB).toFixed(2)),
  },
  afterAllCandidates: {
    totalAbsA: Number(combinedSnap.totalAbsA.toFixed(2)),
    totalAbsB: Number(combinedSnap.totalAbsB.toFixed(2)),
    spread: Number((combinedSnap.totalAbsA - combinedSnap.totalAbsB).toFixed(2)),
  },
  previews,
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

if (process.argv.includes("--markdown")) {
  console.log(`## Daily US-China News Ingestion Preview (\`${report.scorerEngine}\`)`);
  console.log("");
  console.log(
    `- **Qualifying L2+ Candidates:** ${report.candidateCount} (Filtered L1 Rhetoric Digest: ${report.l1DigestCount})`
  );
  console.log(
    `- **Baseline Composite (USA vs CHN):** \`${report.baseline.totalAbsA}\` vs \`${report.baseline.totalAbsB}\` (Spread \`${report.baseline.spread >= 0 ? "+" : ""}${report.baseline.spread}\`)`
  );
  console.log(
    `- **Projected After All Candidates:** \`${report.afterAllCandidates.totalAbsA}\` vs \`${report.afterAllCandidates.totalAbsB}\` (Spread \`${report.afterAllCandidates.spread >= 0 ? "+" : ""}${report.afterAllCandidates.spread}\`)`
  );
  console.log("");
  console.log("| ID | Date | Level | Regime | Cred | ΔUSA | ΔCHN | ΔSpread | Contagion | Review |");
  console.log("|---|---|---|---|---:|---:|---:|---:|---:|---|");
  for (const p of previews) {
    const flag =
      p.directionStatus === "undetermined"
        ? "✋ Set direction"
        : p.requiresManualReview
          ? "⚠ Review"
          : "✓ Ready";
    console.log(
      `| \`${p.id}\` | ${p.date} | ${p.level} | \`${p.regime}\` | ${p.cred.toFixed(2)} | ${p.deltaAbsA >= 0 ? "+" : ""}${p.deltaAbsA.toFixed(2)} | ${p.deltaAbsB >= 0 ? "+" : ""}${p.deltaAbsB.toFixed(2)} | ${p.deltaSpread >= 0 ? "+" : ""}${p.deltaSpread.toFixed(2)} | ${p.contagionCount} | ${flag} |`
    );
  }
  const watchlist = payload.watchlist ?? [];
  if (watchlist.length > 0) {
    console.log("");
    console.log("### Watchlist: not in force yet, so not scored");
    console.log("");
    for (const w of watchlist) {
      // Headlines come from outside: a code span keeps links and mentions inert.
      const title = w.title.replace(/[`\r\n]/g, " ");
      console.log(`- ${w.date}: \`${title}\` (${w.articleUrls.length} article(s))`);
    }
  }
  process.exit(0);
}

console.log(`=== Candidate News Impact Preview (${report.scorerEngine}) ===`);
console.log(
  `Baseline: A=${report.baseline.totalAbsA} B=${report.baseline.totalAbsB} (Spread +${report.baseline.spread}) -> After ${report.candidateCount} L2+ event(s): A=${report.afterAllCandidates.totalAbsA} B=${report.afterAllCandidates.totalAbsB} (Spread +${report.afterAllCandidates.spread})`
);
for (const p of previews) {
  console.log(
    `- [${p.level}/${p.regime}] ${p.id} (${p.date}): ΔA=${p.deltaAbsA >= 0 ? "+" : ""}${p.deltaAbsA.toFixed(2)}, ΔB=${p.deltaAbsB >= 0 ? "+" : ""}${p.deltaAbsB.toFixed(2)}, ΔSpread=${p.deltaSpread >= 0 ? "+" : ""}${p.deltaSpread.toFixed(2)}, 2nd-order contagion=${p.contagionCount}`
  );
}
