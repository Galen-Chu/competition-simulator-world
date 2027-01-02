import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ACTION_CARDS,
  DIMENSIONS,
  LEVEL_CONFIG,
  SimulationSession,
  SwingProxyBot,
  WeakestDimensionBot,
  buildActionFromCard,
  buildBranchScenario,
  compareScenarios,
  evaluateClosedLoopTimeline,
  evaluateFullTimeline,
  evaluateGameOutcome,
  evaluateRegionalBlocs,
  evaluateScenarioAt,
  evaluateScenarioBranches,
  injectEvent,
  runAutoMatch,
  withoutPlayedEvents,
  runBacktestBenchmark,
  estimateTrend,
  historyFromData,
  runRelativeBenchmark,
  runTensionBenchmark,
  runMetaCalibration,
  saturationFactor,
} from "../src/index.ts";
import type { GeopoliticalEvent, HistoryData, RelativeBenchmark, ScenarioDefinition, TensionBenchmark } from "../src/index.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../..");

function loadScenario(filename: string): ScenarioDefinition {
  const fullPath = resolve(repoRoot, "scenarios", filename);
  return JSON.parse(readFileSync(fullPath, "utf8")) as ScenarioDefinition;
}

const usCn = loadScenario("us_cn_2022_2026.json");
const coldWar = loadScenario("cold_war_1947_1991.json");
const usJp = loadScenario("us_jp_1980_1995.json");
const gameMod = loadScenario("game_mod_template.json");

interface NewsInbox {
  candidateCount: number;
  l1DigestCount: number;
  candidates: Array<{ event: GeopoliticalEvent }>;
  l1Digest: Array<{ event: GeopoliticalEvent }>;
}

/** Invariants that hold for any news day, however many events it produced. */
function assertValidInbox(inbox: NewsInbox): void {
  assert.equal(inbox.candidateCount, inbox.candidates.length);
  assert.equal(inbox.l1DigestCount, inbox.l1Digest.length);
  for (const item of inbox.l1Digest) assert.equal(item.event.level, "L1");

  let merged = usCn;
  for (const { event: ev } of inbox.candidates) {
    assert.notEqual(ev.level, "L1");
    const gammaSum = ev.impacts.reduce((s, imp) => s + imp.gamma, 0);
    assert.ok(Math.abs(gammaSum - 1.0) < 1e-6);
    assert.ok(ev.perspectives.a && ev.perspectives.b && ev.perspectives.n);
    merged = injectEvent(merged, ev);
  }
  const after = evaluateScenarioAt(merged, merged.events.length - 1);
  assert.ok(after.totalAbsA > 0 && after.totalAbsB > 0);
}

describe("Bipolar Geopolitics Core Engine (v1.0)", () => {
  it("exposes 6 power dimensions and 4 event levels", () => {
    assert.equal(DIMENSIONS.length, 6);
    assert.deepEqual(
      DIMENSIONS.map((d) => d.id),
      ["D1", "D2", "D3", "D4", "D5", "D6"]
    );
    assert.equal(LEVEL_CONFIG.L1.halfLifeDays, 7);
    assert.equal(LEVEL_CONFIG.L2.halfLifeDays, 30);
    assert.equal(LEVEL_CONFIG.L3.halfLifeDays, 90);
    assert.equal(LEVEL_CONFIG.L4.halfLifeDays, 180);
  });

  it("Fix 1: applies soft-cap damping only above 88 / below 12 with 0.45 floor", () => {
    assert.equal(saturationFactor(88, 1), 1.0);
    assert.equal(saturationFactor(80, 1), 1.0);
    assert.equal(saturationFactor(90, -1), 1.0); // Moving away from ceiling is undamped
    assert.ok(Math.abs(saturationFactor(91, 1) - 0.75) < 1e-9);
    assert.equal(saturationFactor(98, 1), 0.45); // Floor hit
    assert.equal(saturationFactor(12, -1), 1.0);
    assert.ok(Math.abs(saturationFactor(9, -1) - 0.75) < 1e-9);
    assert.equal(saturationFactor(2, -1), 0.45); // Lower floor hit
  });

  it("Fix 1 & 3: evaluates US-China 2022-2026 timeline with proxy hedging and SpaceX damping", () => {
    const e04Snap = evaluateScenarioAt(usCn, 3); // E04 Philippines EDCA
    assert.equal(e04Snap.event.id, "E04");
    // PHL starts at a_sec=35, a_eco=-25 -> shift (+37, +10) => a_sec=72, a_eco=-15 => tension=87
    assert.equal(e04Snap.proxies.PHL.a_sec, 72);
    assert.equal(e04Snap.proxies.PHL.a_eco, -15);
    assert.equal(e04Snap.proxies.PHL.hedgingTension, 87);
    assert.ok(e04Snap.breakdown.proxyFeedback.length === 1);
    assert.equal(e04Snap.breakdown.proxyFeedback[0].iso, "PHL");

    const e09Snap = evaluateScenarioAt(usCn, 8); // E09 SpaceX vs Qianfan
    assert.equal(e09Snap.event.id, "E09");
    assert.equal(e09Snap.event.regime, "win_win");
    // Both sides progress in D1 & D4, while USA's high D4 score triggers absolute soft-cap damping
    const d4Break = e09Snap.breakdown.dims.find((d) => d.dim === "D4");
    assert.ok(d4Break);
    assert.ok(d4Break.rawA > 0 && d4Break.rawB > 0);
    assert.equal(d4Break.dampedA, true);
    assert.equal(d4Break.dampedB, false);
    // Relative momentum remains uncapped & diverges cleanly
    assert.ok(e09Snap.relIdxA > e09Snap.relIdxB);
  });

  it("Fix 2 & 4: tracks Cold War 1947-1991 Sino-Soviet flip and hard-data anchors", () => {
    const timeline = evaluateFullTimeline(coldWar);
    assert.equal(timeline.length, 16);

    // Before 1972 Nixon visit (CW09, 1969), China is firmly in the Soviet/Red camp
    const pre1972 = timeline[8];
    assert.ok(pre1972.proxies.CHN.composite < -80);

    // After 1972 Nixon visit (CW10), China flips from Red to Blue (positive composite)
    const nixon1972 = timeline[9];
    assert.equal(nixon1972.event.id, "CW10");
    assert.ok(nixon1972.proxies.CHN.composite > 0);

    // Final 1991 dissolution anchor shows USA decisive lead over USSR
    const final1991 = timeline[15];
    assert.equal(final1991.event.id, "CW16");
    assert.equal(final1991.lastAnchorDate, "1991-12-26");
    assert.ok(final1991.totalAbsA - final1991.totalAbsB > 15);
  });

  it("supports custom game-mod scenarios and immutable injectEvent what-if simulation", () => {
    const baseTimeline = evaluateFullTimeline(gameMod);
    assert.equal(baseTimeline.length, 3);
    assert.equal(baseTimeline[2].lastAnchorDate, "2141-01-10");

    const customEvent: GeopoliticalEvent = {
      id: "M04",
      date: "2141-06-01",
      title: "Mars Shipyard Automated Fleet Breakthrough",
      level: "L3",
      category: "frontier_tech",
      regime: "zero_sum",
      mag: 1.3,
      cred: 0.9,
      origin: "MRS",
      arcs: ["SOL", "SYN"],
      impacts: [
        { dim: "D4", gamma: 0.6, dirA: 1, sigA: 0.9, dirB: -1, sigB: 0.5 },
        { dim: "D1", gamma: 0.4, dirA: 1, sigA: 0.8, dirB: -1, sigB: 0.4 },
      ],
      proxyShifts: [{ iso: "MRS", dSec: 10, dEco: 15 }],
      perspectives: { a: "Sol gain", b: "Syndicate loss", n: "Test event" },
    };

    const mutated = injectEvent(gameMod, customEvent);
    // Original scenario must remain untouched
    assert.equal(gameMod.events.length, 3);
    assert.equal(mutated.events.length, 4);

    const before = evaluateScenarioAt(gameMod, 2);
    const after = evaluateScenarioAt(mutated, 3);
    assert.ok(after.totalAbsA > before.totalAbsA);
    assert.equal(after.proxies.MRS.a_sec, 80);
  });

  it("runs posterior hard-data Meta-Calibration with exact bounded weight updates", () => {
    assert.ok(usCn.calibration);
    const res = runMetaCalibration(usCn.calibration);
    assert.ok(Math.abs(res.dnPred - -0.6) < 1e-9);
    assert.ok(Math.abs(res.bPred - 83.4) < 1e-9);
    assert.ok(Math.abs(res.residual - 1.4) < 1e-9);

    // Verified against Route A stress test: 0.974 / 0.940 / 1.069
    assert.ok(Math.abs(res.updates[0].wNew - 0.974074) < 1e-4);
    assert.ok(Math.abs(res.updates[1].wNew - 0.939506) < 1e-4);
    assert.ok(Math.abs(res.updates[2].wNew - 1.069136) < 1e-4);

    // Extreme override must respect [0.70, 1.30] clamp
    const extreme = runMetaCalibration(usCn.calibration, 99.0);
    for (const u of extreme.updates) {
      assert.ok(u.wNew >= 0.7 && u.wNew <= 1.3);
    }
  });

  it("compares US-China modern snapshot against Cold War 1983 SDI benchmark", () => {
    const modernSnap = evaluateScenarioAt(usCn, usCn.events.length - 1);
    const cw1983Snap = evaluateScenarioAt(coldWar, 12); // CW13 SDI + CoCom
    const cmp = compareScenarios(modernSnap, usCn, cw1983Snap, coldWar);

    assert.equal(cmp.dimensionGaps.length, 6);
    assert.ok(cmp.modernHedgingCount > cmp.benchmarkHedgingCount);
    assert.ok(cmp.gapCosineSimilarity >= -1 && cmp.gapCosineSimilarity <= 1);
  });

  it("Route A: walk-forward closed-loop calibration reduces RMSE on Cold War ground-truth anchors", () => {
    assert.ok(coldWar.groundTruthAnchors && coldWar.groundTruthAnchors.length >= 5);
    const closed = evaluateClosedLoopTimeline(coldWar);
    assert.equal(closed.snapshots.length, coldWar.events.length);
    assert.ok(Object.keys(closed.finalCategoryWeights).length >= 2);
    for (const w of Object.values(closed.finalCategoryWeights)) {
      assert.ok(w >= 0.7 && w <= 1.3);
    }

    const backtest = runBacktestBenchmark(coldWar);
    assert.equal(backtest.anchorCount, coldWar.groundTruthAnchors.length);
    assert.ok(backtest.calibratedRmse < backtest.baselineRmse);
    assert.ok(backtest.rmseImprovementPct > 0);
  });

  it("Route B: SimulationSession supports turn stepping, threshold triggers, undo, and JSON save/load", () => {
    const session = new SimulationSession(gameMod, { seed: 99, daysPerTurn: 30 });
    assert.equal(session.getTurn(), 0);
    const initialEvents = session.getScenario().events.length;

    // Applying a turn on game_mod_template should evaluate JUP hedgingTension (110 >= 100) and fire TRG_JOVIAN_SHOWDOWN
    const step1 = session.applyAction({
      actor: "A",
      title: "Sol Forward Fleet Patrol",
      dim: "D4",
      level: "L2",
      targetProxyIso: "MRS",
      dSec: 8,
      dEco: 5,
    });
    assert.equal(step1.turn, 1);
    assert.ok(step1.firedTriggers.includes("TRG_JOVIAN_SHOWDOWN"));
    assert.equal(session.getScenario().events.length, initialEvents + 2);

    // Save/load round-trip preserves turn, fired triggers, and scenario
    const saved = session.saveState();
    const restored = SimulationSession.loadState(JSON.parse(JSON.stringify(saved)));
    assert.equal(restored.getTurn(), 1);
    assert.deepEqual(restored.getFiredTriggerIds(), session.getFiredTriggerIds());
    assert.equal(restored.getSnapshot().totalAbsA, session.getSnapshot().totalAbsA);

    // Undo cleanly reverts turn 1 & trigger
    assert.equal(session.undo(), true);
    assert.equal(session.getTurn(), 0);
    assert.equal(session.getScenario().events.length, initialEvents);
    assert.deepEqual(session.getFiredTriggerIds(), []);
  });

  it("Route B: runAutoMatch produces reproducible AI-vs-AI games with the same seed", () => {
    const match1 = runAutoMatch(gameMod, SwingProxyBot, WeakestDimensionBot, 4, { seed: 1337 });
    const match2 = runAutoMatch(gameMod, SwingProxyBot, WeakestDimensionBot, 4, { seed: 1337 });

    assert.equal(match1.turnsPlayed, 4);
    assert.equal(match1.finalSpread, match2.finalSpread);
    assert.deepEqual(match1.firedTriggers, match2.firedTriggers);
    assert.ok(match1.firedTriggers.includes("TRG_JOVIAN_SHOWDOWN"));
  });

  it("v1.4 Direction A: US-Japan 1980-1995 benchmark reduces RMSE and fires supply-chain trigger", () => {
    const timeline = evaluateFullTimeline(usJp);
    assert.equal(timeline.length, 8);
    // By 1995 (UJ08), USA widens D1 tech lead over Japan while Taiwan & Korea surge
    const final1995 = timeline[7];
    assert.ok(final1995.absA.D1 > final1995.absB.D1 + 10);
    assert.ok(final1995.proxies.TWN.composite >= 60);

    const backtest = runBacktestBenchmark(usJp);
    assert.equal(backtest.anchorCount, 5);
    assert.ok(backtest.calibratedRmse < backtest.baselineRmse);

    const session = new SimulationSession(usJp, { seed: 1995 });
    const step = session.stepTurn([]);
    assert.ok(step.firedTriggers.includes("TRG_SILICON_SHIFT_ASIA"));
  });

  it("v1.5 Direction B: Action Cards and Victory/Ending evaluator handle hegemony, collapse, and turn limits", () => {
    assert.equal(ACTION_CARDS.length, 7);
    const session = new SimulationSession(gameMod, { seed: 42, daysPerTurn: 45 });

    const act1 = buildActionFromCard("tech_breakthrough", "A", session.getScenario(), 1);
    const act2 = buildActionFromCard("proxy_courtship", "A", session.getScenario(), 1, "JUP");
    assert.ok(!("proxyShifts" in act2));
    assert.equal(act2.targetProxyIso, "JUP");

    session.stepTurn([act1, act2]);
    const ongoing = session.evaluateOutcome({ maxTurns: 8 });
    assert.equal(ongoing.isOver, false);
    assert.equal(ongoing.endingId, "ongoing");

    // Low hegemonyGain threshold triggers decisive Hegemony victory
    const hegemony = session.evaluateOutcome({ hegemonyGain: 0.2, hegemonyMinTurn: 1 });
    assert.equal(hegemony.isOver, true);
    assert.equal(hegemony.endingId, "hegemony");
    assert.equal(hegemony.winner, "A");

    // High collapseThreshold triggers Systemic Collapse ending on weaker D6/composite side
    const snap = session.getSnapshot();
    const collapse = evaluateGameOutcome(session.getScenario(), snap, 2, 0, {
      collapseThreshold: snap.totalAbsB + 0.5,
    });
    assert.equal(collapse.isOver, true);
    assert.equal(collapse.endingId, "systemic_collapse");
    assert.equal(collapse.winner, "A");

    // Turn-limit settlement resolves cleanly
    const turnEnd = evaluateGameOutcome(session.getScenario(), snap, 8, snap.totalAbsA - snap.totalAbsB + 1, {
      maxTurns: 8,
      collapseThreshold: 10,
      coalitionRatio: 1.0,
    });
    assert.equal(turnEnd.isOver, true);
    assert.equal(turnEnd.endingId, "turn_limit_lead");
    assert.equal(turnEnd.winner, "B", "B gained through play although A is still ahead");
  });

  it("v2.0 Direction C: propagates 2nd-order supply-chain contagion without double-counting direct shifts", () => {
    // E02 directly shifts NLD (+8,+12) and JPN (+5,+10); NLD -> TWN link should trigger 2nd-order contagion to TWN
    const e02Snap = evaluateScenarioAt(usCn, 1);
    assert.equal(e02Snap.event.id, "E02");
    assert.ok(e02Snap.breakdown.contagionEvents && e02Snap.breakdown.contagionEvents.length >= 1);
    const nldToTwn = e02Snap.breakdown.contagionEvents.find(
      (c) => c.from === "NLD" && c.to === "TWN"
    );
    assert.ok(nldToTwn);
    assert.ok(nldToTwn.dEco > 0);
  });

  it("v2.0 Direction C: evaluates Third-Pole Regional Blocs and 2026-2030 Multi-Branch Scenario Tree", () => {
    const latest = evaluateScenarioAt(usCn, usCn.events.length - 1);
    const blocs = evaluateRegionalBlocs(usCn, latest);
    assert.equal(blocs.length, 3);
    const asean = blocs.find((b) => b.id === "ASEAN");
    assert.ok(asean);
    assert.equal(asean.stance, "Strategic Hedging (Third Pole)");
    assert.ok(asean.autonomyIndex >= 70);

    const tree = evaluateScenarioBranches(usCn);
    assert.equal(tree.branchCount, 3);
    assert.ok(tree.spreadRange.max > tree.spreadRange.min);

    // The crisis pushes both sides below their starting index at its peak, and its
    // shock on both is still negative at the end, though fading.
    const crisis = tree.branches.find((b) => b.branchId === "strait_chokepoint_crisis");
    assert.ok(crisis);
    const peak = crisis.timeline.find((t) => t.event.id === "B3_02");
    assert.ok(peak && peak.relIdxA < 100 && peak.relIdxB < 100);
    assert.ok(crisis.finalSnapshot.totalShockA < 0 && crisis.finalSnapshot.totalShockB < 0);

    // Materialized branch integrates seamlessly with Direction B SimulationSession
    const branchScenario = buildBranchScenario(usCn, "ai_quantum_leap");
    const branch = usCn.branches!.find((b) => b.id === "ai_quantum_leap")!;
    const forkIdx = usCn.events.findIndex((e) => e.id === branch.forkFromEventId);
    assert.equal(branchScenario.events.length, forkIdx + 1 + branch.events.length);
    const branchSession = new SimulationSession(branchScenario, { seed: 2030 });
    const res = branchSession.stepTurn([]);
    assert.equal(res.turn, 1);
  });

  it("v2.1 Real-Time News Pipeline: committed inbox is valid and injects cleanly", () => {
    assertValidInbox(
      JSON.parse(readFileSync(resolve(repoRoot, "data/news/latest_candidates.json"), "utf8")) as NewsInbox
    );
  });

  it("v2.1 Real-Time News Pipeline: offline fixture keeps L2+ events and filters L1 rhetoric", () => {
    const dir = mkdtempSync(join(tmpdir(), "news-pipeline-"));
    try {
      const clusters = join(dir, "clusters.json");
      const out = join(dir, "candidates.json");
      const opts = { cwd: repoRoot, stdio: "pipe" } as const;
      execFileSync("python3", ["scripts/ingest_news.py", "--offline-demo", "--out", clusters], opts);
      execFileSync(
        "python3",
        ["scripts/score_news_events.py", "--clusters", clusters, "--out", out, "--force-heuristic"],
        opts
      );
      const inbox = JSON.parse(readFileSync(out, "utf8")) as NewsInbox;
      assertValidInbox(inbox);
      assert.equal(inbox.candidateCount, 2);
      assert.equal(inbox.l1DigestCount, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("v2.1 Real-Time News Pipeline: already proposed events are not counted as new", () => {
    const dir = mkdtempSync(join(tmpdir(), "news-new-"));
    try {
      const write = (name: string, candidates: Array<[id: string, url: string]>): string => {
        const path = join(dir, name);
        const body = {
          generatedAt: name,
          candidates: candidates.map(([id, url]) => ({ articleUrls: [url], event: { id } })),
        };
        writeFileSync(path, JSON.stringify(body));
        return path;
      };
      const count = (...paths: string[]): number =>
        Number(
          execFileSync("python3", ["scripts/count_new_candidates.py", ...paths], {
            cwd: repoRoot,
            encoding: "utf8",
          })
        );

      const main = write("main.json", [["E1", "https://example.org/a"]]);
      const earlier = write("earlier.json", [["E2", "https://example.org/b"]]);
      const renamed = write("renamed.json", [
        ["E1X", "https://example.org/a?utm_source=rss"],
        ["E2", "https://example.org/b2"],
      ]);
      const mixed = write("mixed.json", [
        ["E1", "https://example.org/a"],
        ["E3", "https://example.org/c"],
      ]);
      assert.equal(count(renamed, main, earlier), 0);
      assert.equal(count(renamed, main), 1);
      assert.equal(count(mixed, main, earlier), 1);
      assert.equal(count(mixed), 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const benchmarkWithRatio = (later: number): RelativeBenchmark => ({
    scenarioId: usCn.id,
    retrievedAt: "2027-01-01",
    baseYear: 2022,
    trendYears: [2020, 2022],
    pointsPerLog: 10,
    indicators: [
      {
        id: "x",
        dim: "D4",
        label: "x",
        unit: "x",
        source: "x",
        sourceUrl: "https://example.org",
        valuesA: { "2020": 100, "2021": 110, "2022": 121, "2023": 121 * later },
        valuesB: { "2020": 50, "2021": 50, "2022": 50, "2023": 50 },
      },
    ],
  });

  it("Relative benchmark: compares year-end gap changes with real data and a no-change forecast", () => {
    const scenario: ScenarioDefinition = {
      ...usCn,
      // Mid-range scores, so that neither part reaches the 99-point limit
      baseScores: { A: { ...usCn.baseScores.A, D4: 60 }, B: { ...usCn.baseScores.B, D4: 50 } },
      trend: undefined,
      events: [
        {
          ...usCn.events[0],
          date: "2023-01-31",
          level: "L4",
          impacts: [{ dim: "D4", gamma: 1, dirA: 1, sigA: 1, dirB: -1, sigB: 1 }],
          proxyShifts: [],
        },
      ],
    };

    const gain = runRelativeBenchmark(scenario, benchmarkWithRatio(Math.E));
    assert.equal(gain.points.length, 1);
    assert.ok(Math.abs(gain.points[0].observedChange - 10) < 1e-9);
    assert.ok(Math.abs(gain.noChangeRmse - 10) < 1e-9);
    const yearEnd = evaluateScenarioAt(scenario, 0, { asOf: "2023-12-31" });
    const baseGap = scenario.baseScores.A.D4 - scenario.baseScores.B.D4;
    assert.equal(gain.points[0].newsChange, yearEnd.absA.D4 - yearEnd.absB.D4 - baseGap);
    const eventDay = evaluateScenarioAt(scenario, 0);
    assert.ok(yearEnd.absA.D4 < eventDay.absA.D4, "news should have decayed by year end");
    // News points the right way here, but only long-term strength is judged against the data.
    assert.equal(gain.directionHits, 0);
    assert.equal(gain.beatsNoChange, false);

    const withTrend: ScenarioDefinition = {
      ...scenario,
      trend: { startDate: "2022-12-31", estimatedFrom: [2020, 2022], source: "x", gapPerYear: { D4: 8 } },
    };
    const strong = runRelativeBenchmark(withTrend, benchmarkWithRatio(Math.E));
    assert.ok(Math.abs(strong.strengthRmse - 2) < 0.01);
    assert.equal(strong.directionHits, 1);
    assert.equal(strong.beatsNoChange, true);
    assert.ok(Math.abs(strong.points[0].newsChange - gain.points[0].newsChange) < 1e-9);

    const loss = runRelativeBenchmark(withTrend, benchmarkWithRatio(1 / Math.E));
    assert.equal(loss.directionHits, 0);
    assert.equal(loss.beatsNoChange, false);
    assert.throws(() => runRelativeBenchmark(coldWar, benchmarkWithRatio(1)), /not "cold_war/);
  });

  it("Trend: estimate ignores years after the estimation window", () => {
    const expected = 10 * Math.log(1.1);
    for (const later of [0.1, 1, 10]) {
      const data = benchmarkWithRatio(later);
      assert.ok(Math.abs(estimateTrend(data, data.indicators[0]) - expected) < 1e-9);
    }
  });

  it("Trend: grows with time, splits evenly and leaves news scoring unchanged", () => {
    const withTrend: ScenarioDefinition = {
      ...usCn,
      trend: { startDate: "2022-12-31", estimatedFrom: [2017, 2022], source: "x", gapPerYear: { D2: -1 } },
    };
    const plain: ScenarioDefinition = { ...usCn, trend: undefined };
    const last = usCn.events.length - 1;
    const a = evaluateScenarioAt(withTrend, last, { asOf: "2026-12-31" });
    const b = evaluateScenarioAt(plain, last, { asOf: "2026-12-31" });
    assert.ok(Math.abs(a.strengthGap.D2 + 4) < 0.01);
    assert.ok(Math.abs(a.absA.D2 - b.absA.D2 - a.strengthGap.D2 / 2) < 1e-9);
    assert.ok(Math.abs(a.absB.D2 - b.absB.D2 + a.strengthGap.D2 / 2) < 1e-9);
    assert.equal(a.absA.D1, b.absA.D1);
    assert.deepEqual(a.proxies, b.proxies);
    // Long-term strength ignores news, and both parts add up to the combined score.
    assert.deepEqual(b.strengthA, usCn.baseScores.A);
    assert.ok(Math.abs(a.totalShockA - b.totalShockA) < 1e-9);
    assert.ok(Math.abs(a.totalStrengthB + a.totalShockB - a.totalAbsB) < 1e-9);
    assert.ok(evaluateScenarioAt(withTrend, 0).strengthGap.D2 === 0); // before startDate
  });

  it("Trend: the US-China scenario uses exactly what the committed data gives", () => {
    const data = JSON.parse(
      readFileSync(resolve(repoRoot, "data/benchmarks/us_cn_2022_2026.json"), "utf8")
    ) as RelativeBenchmark;
    assert.ok(data.trendYears[1] <= data.baseYear);
    assert.deepEqual(usCn.trend?.estimatedFrom, data.trendYears);
    assert.equal(usCn.trend?.startDate, `${data.baseYear}-12-31`);
    assert.deepEqual(
      usCn.trend?.gapPerYear,
      Object.fromEntries(data.indicators.map((i) => [i.dim, Number(estimateTrend(data, i).toFixed(2))])),
      "update trend.gapPerYear in scenarios/us_cn_2022_2026.json after refreshing the data"
    );
  });

  it("History: interpolates between year ends and holds the last recorded value", () => {
    const sc: ScenarioDefinition = {
      ...usCn,
      trend: undefined,
      history: { source: "x", gapChange: { D2: { "2022": 0, "2023": 4, "2025": 8 } } },
    };
    const gapAt = (asOf: string): number =>
      evaluateScenarioAt(sc, 0, { asOf }).strengthGap.D2;
    assert.equal(evaluateScenarioAt(sc, 0).strengthGap.D2, 0); // before the first year end
    assert.equal(gapAt("2023-12-31"), 4);
    assert.ok(Math.abs(gapAt("2023-07-02") - 2) < 0.02);
    assert.ok(Math.abs(gapAt("2024-12-31") - 6) < 0.02); // across a missing year
    assert.equal(gapAt("2030-01-01"), 8);
  });

  it("History: the past scenarios use exactly what the committed data gives", () => {
    for (const scenario of [coldWar, usJp]) {
      const data = JSON.parse(
        readFileSync(resolve(repoRoot, `data/history/${scenario.id}.json`), "utf8")
      ) as HistoryData;
      assert.deepEqual(scenario.history, historyFromData(data), "run: npm run history:apply");
      assert.equal(scenario.trend, undefined);
    }
    // No data, no change: these stay at their base scores.
    const last = evaluateScenarioAt(coldWar, coldWar.events.length - 1);
    for (const dim of ["D1", "D5", "D6"] as const) assert.equal(last.strengthA[dim], coldWar.baseScores.A[dim]);
  });

  it("Relative benchmark: the committed US-China data covers D1-D4", () => {
    const data = JSON.parse(
      readFileSync(resolve(repoRoot, "data/benchmarks/us_cn_2022_2026.json"), "utf8")
    ) as RelativeBenchmark;
    const result = runRelativeBenchmark(usCn, data);
    assert.deepEqual([...new Set(result.points.map((p) => p.dim))], ["D1", "D2", "D3", "D4"]);
    assert.ok(result.points.every((p) => Number.isFinite(p.observedChange) && Number.isFinite(p.strengthChange)));
  });

  it("Tension benchmark: separates matching, unrelated and short-lived tension", () => {
    const event = (id: string, date: string, level: GeopoliticalEvent["level"]): GeopoliticalEvent => ({
      ...usCn.events[0],
      id,
      date,
      level,
    });
    const sc: ScenarioDefinition = {
      ...usCn,
      events: [event("a", "2012-03-10", "L2"), event("b", "2014-08-10", "L2"), event("c", "2017-05-10", "L2")],
    };
    const make = (spikes: string[]): TensionBenchmark => {
      const values: Record<string, number> = {};
      for (let y = 2011; y <= 2018; y++) {
        for (let m = 1; m <= 12; m++) {
          const key = `${y}-${String(m).padStart(2, "0")}`;
          values[key] = spikes.includes(key) ? 3 : 1;
        }
      }
      return { scenarioId: usCn.id, label: "x", series: "x", unit: "x", source: "x", sourceUrl: "x", license: "x", retrievedAt: "x", values };
    };

    const match = runTensionBenchmark(sc, make(["2012-03", "2014-08", "2017-05"]));
    assert.equal(match.months[0], "2012-03");
    assert.equal(match.months.at(-1), "2017-07");
    assert.equal(match.eventCount, 3);
    assert.ok(Math.abs(match.eventRisePct - 200) < 1e-6);
    assert.ok(match.levelCorrelation > 0.5);
    assert.equal(match.timingEvidence, "clear");
    assert.equal(match.levelEvidence, "clear");

    const unrelated = runTensionBenchmark(sc, make(["2013-02", "2015-11", "2016-06"]));
    assert.equal(unrelated.eventRisePct, 0);
    assert.ok(unrelated.levelCorrelation < 0);
    assert.ok(unrelated.timingPlaceboShare > 0.5);
    assert.equal(unrelated.timingEvidence, "none");
    assert.equal(unrelated.levelEvidence, "none");

    // The same spikes with long-lived events: timing still fits, the level no longer does.
    const slow = { ...sc, events: sc.events.map((e) => ({ ...e, level: "L4" as const })) };
    const lasting = runTensionBenchmark(slow, make(["2012-03", "2014-08", "2017-05"]));
    assert.equal(lasting.eventRisePct, match.eventRisePct);
    assert.ok(lasting.levelCorrelation < match.levelCorrelation - 0.3);

    assert.throws(() => runTensionBenchmark(coldWar, make([])), /not "cold_war/);
  });

  it("Tension benchmark: the committed GPR data covers both scenarios and is credited", () => {
    for (const scenario of [usCn, coldWar]) {
      const data = JSON.parse(
        readFileSync(resolve(repoRoot, `data/benchmarks/tension_${scenario.id}.json`), "utf8")
      ) as TensionBenchmark;
      const res = runTensionBenchmark(scenario, data);
      assert.equal(res.eventCount, scenario.events.length);
      assert.match(data.source, /Caldara.*Iacoviello.*matteoiacoviello\.com/);
      assert.equal(data.license, "CC BY");
    }
  });

  it("Hegemony: a wide opening gap does not end the game, and either side can win through play", () => {
    for (const scenario of [usCn, coldWar, usJp, gameMod]) {
      const idle = new SimulationSession(scenario, { seed: 1, daysPerTurn: 45 });
      for (let t = 1; t < 8; t++) {
        // A minimal action: it only moves the date, so old events fade.
        idle.stepTurn([{ actor: "A", title: "x", dim: "D6", level: "L1", mag: 0.6, cred: 0.2 }]);
        const outcome = idle.evaluateOutcome();
        if (outcome.endingId === "hegemony") assert.fail(`${scenario.id} ended on turn ${t}`);
      }

      for (const side of ["A", "B"] as const) {
        const session = new SimulationSession(scenario, { seed: 1, daysPerTurn: 45 });
        let won = 0;
        for (let t = 1; t <= 8 && !won; t++) {
          const sc = session.getScenario();
          session.stepTurn([
            buildActionFromCard("proxy_courtship", side, sc, t),
            buildActionFromCard("proxy_courtship", side, sc, t),
            buildActionFromCard("cognitive_resilience", side, sc, t),
          ]);
          const outcome = session.evaluateOutcome({ maxTurns: 99 });
          assert.ok(side === "A" ? outcome.metrics.gain > 0 : outcome.metrics.gain < 0);
          if (outcome.endingId === "hegemony") {
            assert.equal(outcome.winner, side);
            won = t;
          }
        }
        assert.ok(won >= 3, `${scenario.id} ${side}: ${won}`);
      }
    }
  });

  it("Hegemony: progress survives save, load and undo, including older saves", () => {
    const session = new SimulationSession(coldWar, { seed: 1, daysPerTurn: 45 });
    const play = () =>
      session.stepTurn([buildActionFromCard("strategic_deterrence", "B", session.getScenario(), 1)]);
    play();
    const first = session.evaluateOutcome().metrics.gain;
    play();
    const second = session.evaluateOutcome().metrics.gain;
    assert.ok(second < first && first < 0);

    const saved = session.saveState();
    assert.equal(SimulationSession.loadState(saved).evaluateOutcome().metrics.gain, second);
    delete saved.openingEventCount;
    assert.equal(SimulationSession.loadState(saved).evaluateOutcome().metrics.gain, second);

    session.undo();
    assert.equal(session.evaluateOutcome().metrics.gain, first);
  });

  it("Turn limit: the side that gained through play wins, and a new game starts clean", () => {
    for (const scenario of [usCn, coldWar, usJp, gameMod]) {
      for (const side of ["A", "B"] as const) {
        const session = new SimulationSession(scenario, { seed: 1, daysPerTurn: 45 });
        for (let t = 1; t <= 8; t++) {
          session.stepTurn([buildActionFromCard("strategic_deterrence", side, session.getScenario(), t)]);
        }
        const config = { hegemonyGain: 99, coalitionRatio: 2, stalemateGain: 0.1 };
        const outcome = session.evaluateOutcome(config);
        assert.equal(outcome.endingId, "turn_limit_lead");
        assert.equal(outcome.winner, side, scenario.id);
        assert.equal(session.evaluateOutcome({ ...config, stalemateGain: 50 }).winner, "DRAW");
        assert.deepEqual(withoutPlayedEvents(session.getScenario()), scenario);
      }
    }
  });
});
