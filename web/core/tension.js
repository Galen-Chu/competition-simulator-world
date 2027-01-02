// Auto-generated from packages/core/src by scripts/build_web.mjs — DO NOT EDIT DIRECTLY.
import { LEVEL_CONFIG, daysBetween } from "./engine.js";
                                                                                                                 

/** Months before an event that count as "normal", and how many of them must have data. */
const BASELINE_MONTHS = 6;
const MIN_BASELINE = 4;
/** The index needs a little time after the last event to show its effect. */
const TAIL_MONTHS = 2;
/** Shifts this close to zero would still overlap with the real dates. */
const MIN_SHIFT = 3;

function addMonths(month        , n        )         {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

function monthEnd(month        )         {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);
}

/** Evidence from the share of shifted dates that do as well as the real ones. */
function evidence(effect        , placeboShare        )                   {
  if (effect <= 0 || placeboShare > 0.1) return "none";
  return placeboShare < 0.01 ? "clear" : "weak";
}

const mean = (xs          )         => xs.reduce((a, b) => a + b, 0) / xs.length;

function correlation(x          , y          )         {
  const mx = mean(x);
  const my = mean(y);
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = 0; i < x.length; i++) {
    xy += (x[i] - mx) * (y[i] - my);
    xx += (x[i] - mx) ** 2;
    yy += (y[i] - my) ** 2;
  }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
}

/**
 * Compare news pressure with a monthly index of real-world tension.
 *
 * Pressure is the sum of event strengths (S x magnitude x credibility), decayed with the
 * model's own half-lives. It has no sign: the index says how tense a period was, not who
 * gained from it. Two things are checked, each against the same calculation with all
 * event dates moved by every possible number of months:
 * - level: does pressure rise and fall with the index?
 * - timing: does the index rise when events happen?
 */
export function runTensionBenchmark(
  scenario                    ,
  data                  
)                         {
  if (data.scenarioId !== scenario.id) {
    throw new Error(`Tension data is for "${data.scenarioId}", not "${scenario.id}".`);
  }
  const dates = scenario.events.map((e) => e.date).sort();
  const months           = [];
  const last = addMonths(dates[dates.length - 1].slice(0, 7), TAIL_MONTHS);
  for (let m = dates[0].slice(0, 7); m <= last; m = addMonths(m, 1)) {
    if (data.values[m] > 0) months.push(m);
  }
  if (months.length < 12) {
    throw new Error(`Tension data for "${scenario.id}" covers only ${months.length} months.`);
  }

  const index = months.map((m) => data.values[m]);
  const pressure = months.map((m) => {
    const end = monthEnd(m);
    return scenario.events
      .filter((e) => e.date <= end)
      .reduce((sum, e) => {
        const cfg = LEVEL_CONFIG[e.level];
        return sum + cfg.S * e.mag * e.cred * Math.pow(2, -daysBetween(e.date, end) / cfg.halfLifeDays);
      }, 0);
  });

  /** ln(rise) of the event month or the one after it, whichever is higher, over the months before. */
  const riseAt = (month        )                     => {
    const before           = [];
    for (let k = 1; k <= BASELINE_MONTHS; k++) {
      const v = data.values[addMonths(month, -k)];
      if (v > 0) before.push(v);
    }
    const after = [data.values[month], data.values[addMonths(month, 1)]].filter((v) => v > 0);
    if (before.length < MIN_BASELINE || after.length === 0) return undefined;
    return Math.log(Math.max(...after) / mean(before));
  };
  /** Geometric mean in percent, so that a few extreme crises do not dominate. */
  const meanRise = (ms          )         => {
    const rises = ms.map(riseAt).filter((r)              => r !== undefined);
    return rises.length ? 100 * (Math.exp(mean(rises)) - 1) : 0;
  };

  const n = months.length;
  const position = new Map(months.map((m, i) => [m, i]));
  const eventPositions = scenario.events
    .map((e) => position.get(e.date.slice(0, 7)))
    .filter((i)              => i !== undefined);
  const levelCorrelation = correlation(pressure, index);
  const eventRisePct = meanRise(eventPositions.map((i) => months[i]));

  let shifts = 0;
  let levelAsGood = 0;
  let timingAsGood = 0;
  for (let k = MIN_SHIFT; k <= n - MIN_SHIFT; k++) {
    shifts++;
    if (correlation(months.map((_, i) => pressure[(i + k) % n]), index) >= levelCorrelation) levelAsGood++;
    if (meanRise(eventPositions.map((i) => months[(i + k) % n])) >= eventRisePct) timingAsGood++;
  }

  const typicalRisePct = meanRise(months);

  return {
    scenarioId: scenario.id,
    months,
    index,
    pressure,
    levelCorrelation,
    levelPlaceboShare: levelAsGood / shifts,
    eventCount: eventPositions.length,
    eventRisePct,
    typicalRisePct,
    timingPlaceboShare: timingAsGood / shifts,
    levelEvidence: evidence(levelCorrelation, levelAsGood / shifts),
    timingEvidence: evidence(eventRisePct - typicalRisePct, timingAsGood / shifts),
  };
}
