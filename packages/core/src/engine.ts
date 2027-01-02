import type {
  DimensionDefinition,
  DimensionId,
  DimensionScores,
  EvaluationOptions,
  EventBreakdown,
  EventLevel,
  GeopoliticalEvent,
  PowerSnapshot,
  ProxyCountryRuntime,
  ScenarioDefinition,
} from "./types.ts";

export const DIMENSIONS: readonly DimensionDefinition[] = [
  { id: "D1", short: "科技太空生技", name: "D1 前沿科技、太空與生技" },
  { id: "D2", short: "經濟供應鏈", name: "D2 經濟金融與戰略供應鏈" },
  { id: "D3", short: "能源資源氣候", name: "D3 能源、資源與氣候規則" },
  { id: "D4", short: "軍事與威懾", name: "D4 軍事與戰略威懾" },
  { id: "D5", short: "外交代理版圖", name: "D5 外交與代理版圖" },
  { id: "D6", short: "韌性與軟實力", name: "D6 內部韌性與社會軟實力" },
] as const;

export const DIMENSION_IDS: readonly DimensionId[] = ["D1", "D2", "D3", "D4", "D5", "D6"] as const;

/**
 * Half-lives follow how fast real tension fades. L4 was picked on Cold War data up to 1968
 * (120 to 270 days fit about equally well); L3 rests on US-China data alone and L2 was
 * shortened to match, so both are weaker. See `npm run benchmark:tension`.
 * Lasting effects belong in long-term strength, not here.
 */
export const LEVEL_CONFIG: Record<EventLevel, { S: number; halfLifeDays: number; label: string }> = {
  L1: { S: 0.3, halfLifeDays: 7, label: "L1 敘事表態" },
  L2: { S: 1.2, halfLifeDays: 30, label: "L2 戰術摩擦" },
  L3: { S: 3.0, halfLifeDays: 90, label: "L3 制度里程碑" },
  L4: { S: 7.0, halfLifeDays: 180, label: "L4 歷史轉折" },
};

/**
 * v1.0 Fix 1: Soft-cap boundary damping starting at >88 (or <12) with 0.45 floor.
 * Applied ONLY to Absolute Scores (0-100); Relative Momentum remains uncapped.
 */
export function saturationFactor(score: number, dir: number): number {
  if (dir > 0 && score > 88) {
    return Math.max(0.45, (100 - score) / 12);
  }
  if (dir < 0 && score < 12) {
    return Math.max(0.45, score / 12);
  }
  return 1.0;
}

export function daysBetween(startIso: string, endIso: string): number {
  const diffMs = new Date(endIso).getTime() - new Date(startIso).getTime();
  return Math.max(0, diffMs / 86_400_000);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Year-end values, interpolated in between and held constant outside the recorded years. */
function valueAt(byYear: Record<string, number>, date: string): number {
  let before: { date: string; value: number } | undefined;
  for (const year of Object.keys(byYear).sort()) {
    const point = { date: `${year}-12-31`, value: byYear[year] };
    if (point.date >= date) {
      if (!before) return point.value;
      const share = daysBetween(before.date, date) / daysBetween(before.date, point.date);
      return before.value + (point.value - before.value) * share;
    }
    before = point;
  }
  return before?.value ?? 0;
}

/** Change of the A-minus-B gap since the base scores that comes from the trend or history. */
function longTermGap(scenario: ScenarioDefinition, date: string): DimensionScores {
  const gap: DimensionScores = { D1: 0, D2: 0, D3: 0, D4: 0, D5: 0, D6: 0 };
  const years = scenario.trend ? daysBetween(scenario.trend.startDate, date) / 365.25 : 0;
  for (const dimId of DIMENSION_IDS) {
    const recorded = scenario.history?.gapChange[dimId];
    gap[dimId] = recorded ? valueAt(recorded, date) : (scenario.trend?.gapPerYear[dimId] ?? 0) * years;
  }
  return gap;
}

/**
 * Evaluate a bipolar scenario deterministically at event index `idx`.
 *
 * Implements all four Route-A verified rules:
 * 1. Decoupled soft-cap (>88) for Absolute vs uncapped Relative Momentum.
 * 2. Regime tagging (`zero_sum`, `lose_lose`, `win_win`, `unilateral`).
 * 3. Single-channel proxy spillover (`dComp * leverage`) to prevent double counting.
 * 4. Hard-data anchor absorption attenuation (`isAnchor`) across settlement windows.
 */
export function evaluateScenarioAt(
  scenario: ScenarioDefinition,
  idx: number,
  options: EvaluationOptions = {}
): PowerSnapshot {
  const events = scenario.events;
  if (events.length === 0) {
    throw new Error(`Scenario "${scenario.id}" contains no events.`);
  }

  const clampedIdx = clamp(Math.trunc(idx), 0, events.length - 1);
  const currentEvent = events[clampedIdx];
  const currentDate =
    options.asOf && options.asOf > currentEvent.date ? options.asOf : currentEvent.date;
  const leverageScale = options.proxyLeverageScale ?? 0.65;
  const catWeights = options.categoryWeights ?? {};

  // Clone proxies into runtime states
  const proxies: Record<string, ProxyCountryRuntime> = {};
  for (const [iso, p] of Object.entries(scenario.proxies)) {
    proxies[iso] = {
      ...p,
      lev: { ...p.lev },
      composite: 0.5 * (p.a_sec + p.a_eco),
      hedgingTension: Math.abs(p.a_sec - p.a_eco),
      recentShift: null,
    };
  }

  const absA: DimensionScores = { ...scenario.baseScores.A };
  const absB: DimensionScores = { ...scenario.baseScores.B };
  const relDeltaA: DimensionScores = { D1: 0, D2: 0, D3: 0, D4: 0, D5: 0, D6: 0 };
  const relDeltaB: DimensionScores = { D1: 0, D2: 0, D3: 0, D4: 0, D5: 0, D6: 0 };

  let lastAnchorDate = events[0].date;
  let activeEventBreakdown: EventBreakdown = { dims: [], proxyFeedback: [], totA: 0, totB: 0 };

  for (let i = 0; i <= clampedIdx; i++) {
    const ev = events[i];
    if (ev.isAnchor) {
      lastAnchorDate = ev.date;
    }

    const cfg = LEVEL_CONFIG[ev.level];
    const wCat = catWeights[ev.category] ?? 1.0;
    const dt = daysBetween(ev.date, currentDate);
    const decay = Math.pow(2, -dt / cfg.halfLifeDays);

    // Fix 4: Hard-data anchor absorption attenuation for past checkpoints
    let absRetention = 1.0;
    for (let j = i + 1; j <= clampedIdx; j++) {
      if (events[j].isAnchor) {
        const isLongTail =
          ev.level === "L4" ||
          ev.category === "frontier_tech" ||
          ev.category === "space_tech_mil";
        absRetention *= isLongTail ? 0.65 : 0.45;
      }
    }
    const effFactor = decay * absRetention;

    const evBreak: EventBreakdown = {
      dims: [],
      proxyFeedback: [],
      contagionEvents: [],
      totA: 0,
      totB: 0,
    };

    // Direct dimension impacts
    for (const imp of ev.impacts) {
      const rawA = imp.dirA * cfg.S * ev.mag * ev.cred * wCat * imp.gamma * imp.sigA;
      const rawB = imp.dirB * cfg.S * ev.mag * ev.cred * wCat * imp.gamma * imp.sigB;

      // Relative trajectory (uncapped)
      relDeltaA[imp.dim] += rawA * effFactor;
      relDeltaB[imp.dim] += rawB * effFactor;

      // Absolute score (soft-capped >88 / <12)
      const fA = saturationFactor(absA[imp.dim], imp.dirA);
      const fB = saturationFactor(absB[imp.dim], imp.dirB);
      absA[imp.dim] = clamp(absA[imp.dim] + rawA * fA * effFactor, 5, 99);
      absB[imp.dim] = clamp(absB[imp.dim] + rawB * fB * effFactor, 5, 99);

      if (i === clampedIdx) {
        evBreak.dims.push({
          dim: imp.dim,
          gamma: imp.gamma,
          rawA,
          rawB,
          absA: rawA * fA,
          absB: rawB * fB,
          dampedA: fA < 1,
          dampedB: fB < 1,
        });
        evBreak.totA += rawA;
        evBreak.totB += rawB;
      }
    }

    // Fix 3: Single-channel proxy country dual-axis shifts & leverage feedback
    const directShiftedIsos = new Set((ev.proxyShifts ?? []).map((ps) => ps.iso));
    for (const ps of ev.proxyShifts ?? []) {
      const p = proxies[ps.iso];
      if (!p) continue;
      p.a_sec = clamp(p.a_sec + ps.dSec, -100, 100);
      p.a_eco = clamp(p.a_eco + ps.dEco, -100, 100);
      p.composite = 0.5 * (p.a_sec + p.a_eco);
      p.hedgingTension = Math.abs(p.a_sec - p.a_eco);
      p.recentShift = { eventId: ev.id, title: ev.title, dSec: ps.dSec, dEco: ps.dEco };

      const dComp = 0.5 * ps.dSec + 0.5 * ps.dEco;
      const fbDims: Partial<DimensionScores> = {};

      for (const dimId of DIMENSION_IDS) {
        const L = p.lev[dimId] ?? 0;
        if (L > 0 && dComp !== 0) {
          const spill = dComp * L * leverageScale;
          relDeltaA[dimId] += spill * effFactor;
          relDeltaB[dimId] -= spill * effFactor;

          const fA = saturationFactor(absA[dimId], spill > 0 ? 1 : -1);
          const fB = saturationFactor(absB[dimId], spill > 0 ? -1 : 1);
          absA[dimId] = clamp(absA[dimId] + spill * fA * effFactor, 5, 99);
          absB[dimId] = clamp(absB[dimId] - spill * fB * effFactor, 5, 99);

          if (Math.abs(spill) >= 0.08) {
            fbDims[dimId] = spill;
          }
        }
      }

      if (i === clampedIdx) {
        evBreak.proxyFeedback.push({
          iso: ps.iso,
          name: p.name,
          dSec: ps.dSec,
          dEco: ps.dEco,
          dComp,
          fbDims,
        });
      }
    }

    // v2.0 Direction C: Second-order supply-chain / geopolitical contagion network
    const links = scenario.networkLinks ?? [];
    if (links.length > 0 && (ev.proxyShifts ?? []).length > 0) {
      for (const ps of ev.proxyShifts ?? []) {
        for (const link of links) {
          if (link.from !== ps.iso || directShiftedIsos.has(link.to)) continue;
          const target = proxies[link.to];
          if (!target || target.core) continue;

          const isSecChannel = link.channel === "security";
          const dSec2 = Number((ps.dSec * link.weight * (isSecChannel ? 1.0 : 0.35)).toFixed(2));
          const dEco2 = Number((ps.dEco * link.weight * (isSecChannel ? 0.35 : 1.0)).toFixed(2));
          if (Math.abs(dSec2) < 0.25 && Math.abs(dEco2) < 0.25) continue;

          target.a_sec = clamp(target.a_sec + dSec2, -100, 100);
          target.a_eco = clamp(target.a_eco + dEco2, -100, 100);
          target.composite = 0.5 * (target.a_sec + target.a_eco);
          target.hedgingTension = Math.abs(target.a_sec - target.a_eco);

          const dComp2 = 0.5 * dSec2 + 0.5 * dEco2;
          for (const dimId of DIMENSION_IDS) {
            const L = target.lev[dimId] ?? 0;
            if (L > 0 && dComp2 !== 0) {
              const spill2 = dComp2 * L * leverageScale * 0.5;
              relDeltaA[dimId] += spill2 * effFactor;
              relDeltaB[dimId] -= spill2 * effFactor;
              const fA = saturationFactor(absA[dimId], spill2 > 0 ? 1 : -1);
              const fB = saturationFactor(absB[dimId], spill2 > 0 ? -1 : 1);
              absA[dimId] = clamp(absA[dimId] + spill2 * fA * effFactor, 5, 99);
              absB[dimId] = clamp(absB[dimId] - spill2 * fB * effFactor, 5, 99);
            }
          }

          if (i === clampedIdx) {
            evBreak.contagionEvents?.push({
              from: link.from,
              to: link.to,
              toName: target.name,
              channel: link.channel,
              label: link.label,
              dSec: dSec2,
              dEco: dEco2,
            });
          }
        }
      }
    }

    if (i === clampedIdx) {
      activeEventBreakdown = evBreak;
    }
  }

  // Long-term strength: added after the events so that it never changes how news is scored
  const strengthGap = longTermGap(scenario, currentDate);
  const strengthA: DimensionScores = { ...scenario.baseScores.A };
  const strengthB: DimensionScores = { ...scenario.baseScores.B };
  for (const dimId of DIMENSION_IDS) {
    const half = strengthGap[dimId] / 2;
    if (half === 0) continue;
    strengthA[dimId] = clamp(strengthA[dimId] + half, 5, 99);
    strengthB[dimId] = clamp(strengthB[dimId] - half, 5, 99);
    absA[dimId] = clamp(absA[dimId] + half, 5, 99);
    absB[dimId] = clamp(absB[dimId] - half, 5, 99);
    relDeltaA[dimId] += half;
    relDeltaB[dimId] -= half;
  }

  // Weighted Composite Absolute & Relative Base=100
  const dimWeights = options.dimensionWeights ?? {};
  let wSum = 0;
  let compA = 0;
  let compB = 0;
  let strA = 0;
  let strB = 0;
  let relSumA = 0;
  let relSumB = 0;

  for (const dimId of DIMENSION_IDS) {
    const w = dimWeights[dimId] ?? 1.0;
    wSum += w;
    compA += absA[dimId] * w;
    compB += absB[dimId] * w;
    strA += strengthA[dimId] * w;
    strB += strengthB[dimId] * w;
    relSumA += relDeltaA[dimId] * w;
    relSumB += relDeltaB[dimId] * w;
  }

  return {
    idx: clampedIdx,
    event: currentEvent,
    breakdown: activeEventBreakdown,
    lastAnchorDate,
    absA,
    absB,
    strengthGap,
    strengthA,
    strengthB,
    totalStrengthA: strA / wSum,
    totalStrengthB: strB / wSum,
    totalShockA: (compA - strA) / wSum,
    totalShockB: (compB - strB) / wSum,
    totalAbsA: compA / wSum,
    totalAbsB: compB / wSum,
    relIdxA: 100 + (relSumA / wSum) * 1.6,
    relIdxB: 100 + (relSumB / wSum) * 1.6,
    proxies,
  };
}

/** Compute the full timeline trajectory of snapshots for a scenario. */
export function evaluateFullTimeline(
  scenario: ScenarioDefinition,
  options: EvaluationOptions = {}
): PowerSnapshot[] {
  return scenario.events.map((_, i) => evaluateScenarioAt(scenario, i, options));
}

/**
 * Immutable helper for What-If simulation or game-mod runtime event injection.
 * Inserts the new event while preserving chronological order.
 */
export function injectEvent(
  scenario: ScenarioDefinition,
  newEvent: GeopoliticalEvent
): ScenarioDefinition {
  const nextEvents = [...scenario.events, newEvent].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  return {
    ...scenario,
    events: nextEvents,
  };
}
