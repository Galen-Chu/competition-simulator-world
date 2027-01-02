import { DIMENSION_IDS } from "./engine.ts";
import { SimulationSession } from "./session.ts";
import type { SessionOptions } from "./session.ts";
import type {
  DimensionId,
  GameAction,
  PowerSnapshot,
  ScenarioDefinition,
  TurnStepResult,
} from "./types.ts";

export interface BotDecisionContext {
  actor: "A" | "B";
  scenario: ScenarioDefinition;
  snapshot: PowerSnapshot;
  turn: number;
  rng: () => number;
}

export interface BotPolicy {
  readonly name: string;
  chooseAction(ctx: BotDecisionContext): GameAction;
}

/**
 * Policy 1: Reinforces the actor's lowest-scoring dimension among D1-D6.
 */
export const WeakestDimensionBot: BotPolicy = {
  name: "WeakestDimensionBot",
  chooseAction({ actor, scenario, snapshot, turn, rng }) {
    const scores = actor === "A" ? snapshot.absA : snapshot.absB;
    let weakest: DimensionId = "D1";
    let minVal = Infinity;
    for (const d of DIMENSION_IDS) {
      if (scores[d] < minVal) {
        minVal = scores[d];
        weakest = d;
      }
    }
    const actorName = actor === "A" ? scenario.sideA.name : scenario.sideB.name;
    const mag = Number((1.0 + rng() * 0.35).toFixed(2));
    return {
      actor,
      title: `${actorName} 補強短板計畫：${weakest} 專項升級 (T${turn})`,
      dim: weakest,
      level: "L2",
      category: "bot_reinforce",
      regime: "win_win",
      mag,
    };
  },
};

/**
 * Policy 2: Targets the highest-tension / highest-leverage non-core swing proxy
 * to shift both security and economic alignment toward the actor's camp.
 */
export const SwingProxyBot: BotPolicy = {
  name: "SwingProxyBot",
  chooseAction({ actor, scenario, snapshot, turn, rng }) {
    const sign = actor === "A" ? 1 : -1;
    let bestIso = scenario.defaultCountry;
    let bestScore = -Infinity;

    for (const [iso, p] of Object.entries(snapshot.proxies)) {
      if (p.core) continue;
      const totalLev = DIMENSION_IDS.reduce((s, d) => s + (p.lev[d] ?? 0), 0);
      // Favor high-leverage countries not yet fully locked into our camp
      const roomToGain = Math.max(0, 100 - sign * p.composite);
      const priority = totalLev * (roomToGain + p.hedgingTension * 0.6) + rng() * 0.5;
      if (priority > bestScore) {
        bestScore = priority;
        bestIso = iso;
      }
    }

    const proxy = snapshot.proxies[bestIso];
    const actorName = actor === "A" ? scenario.sideA.name : scenario.sideB.name;
    const shiftSec = sign * Math.round(10 + rng() * 8);
    const shiftEco = sign * Math.round(8 + rng() * 8);

    return {
      actor,
      title: `${actorName} 爭取關鍵代理節點：${proxy ? proxy.name : bestIso} (T${turn})`,
      dim: "D4",
      level: "L2",
      category: "bot_proxy_courtship",
      regime: "zero_sum",
      mag: 1.05,
      targetProxyIso: bestIso,
      dSec: shiftSec,
      dEco: shiftEco,
    };
  },
};

export interface AutoMatchSummary {
  scenarioId: string;
  policyA: string;
  policyB: string;
  turnsPlayed: number;
  initialSpread: number;
  finalSpread: number;
  /** Change in A - B caused by play; decides the winner. */
  gain: number;
  winner: "A" | "B" | "DRAW";
  firedTriggers: string[];
  turnResults: TurnStepResult[];
  finalSnapshot: PowerSnapshot;
}

/**
 * Run a deterministic multi-turn AI-vs-AI bipolar match using SimulationSession.
 */
export function runAutoMatch(
  scenario: ScenarioDefinition,
  policyA: BotPolicy,
  policyB: BotPolicy,
  turns: number,
  options: SessionOptions = {}
): AutoMatchSummary {
  const session = new SimulationSession(scenario, options);
  const initialSnap = session.getSnapshot();
  const initialSpread = initialSnap.totalAbsA - initialSnap.totalAbsB;
  const turnResults: TurnStepResult[] = [];

  for (let t = 1; t <= turns; t++) {
    const snap = session.getSnapshot();
    const sc = session.getScenario();
    const actA = policyA.chooseAction({
      actor: "A",
      scenario: sc,
      snapshot: snap,
      turn: t,
      rng: () => session.random(),
    });
    const actB = policyB.chooseAction({
      actor: "B",
      scenario: sc,
      snapshot: snap,
      turn: t,
      rng: () => session.random(),
    });
    turnResults.push(session.stepTurn([actA, actB]));
  }

  const finalSnapshot = session.getSnapshot();
  const finalSpread = finalSnapshot.totalAbsA - finalSnapshot.totalAbsB;
  // Same settlement as the playable mode: who gained through play, not who started ahead.
  const gain = session.evaluateOutcome().metrics.gain;
  const winner = Math.abs(gain) < 0.25 ? "DRAW" : gain > 0 ? "A" : "B";

  return {
    scenarioId: scenario.id,
    policyA: policyA.name,
    policyB: policyB.name,
    turnsPlayed: turns,
    initialSpread,
    finalSpread,
    gain,
    winner,
    firedTriggers: session.getFiredTriggerIds(),
    turnResults,
    finalSnapshot,
  };
}
