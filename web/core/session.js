// Auto-generated from packages/core/src by scripts/build_web.mjs — DO NOT EDIT DIRECTLY.
import { evaluateScenarioAt, injectEvent } from "./engine.js";
import { evaluateGameOutcome } from "./game_rules.js";
                                                                  
             
                    
             
                    
                
                     
                  
                         
                   
                 
                    

                                 
                                               
                
                                                                 
                       
                                                                            
                                  
 

function deepClone   (obj   )    {
  return JSON.parse(JSON.stringify(obj))     ;
}

/** Ids given to events added during play. */
const PLAYED_EVENT_ID = /^(T\d+_[AB]_\d+|TRG_.+_T\d+)$/;

/** The scenario as it was before any turn was played; events added by other means stay. */
export function withoutPlayedEvents(scenario                    )                     {
  return { ...scenario, events: scenario.events.filter((e) => !PLAYED_EVENT_ID.test(e.id)) };
}

function addDaysIso(isoDate        , days        )         {
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) {
    return isoDate;
  }
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Deterministic Mulberry32 PRNG returning next state and float in [0, 1). */
export function nextRandom(state        )                                       {
  const nextState = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { nextState, value };
}

export function evaluateTriggerCondition(
  condition                  ,
  snap               
)          {
  switch (condition.kind) {
    case "proxy_tension_gte": {
      const p = snap.proxies[condition.iso];
      return Boolean(p && p.hedgingTension >= condition.threshold);
    }
    case "proxy_composite_gte": {
      const p = snap.proxies[condition.iso];
      return Boolean(p && p.composite >= condition.threshold);
    }
    case "proxy_composite_lte": {
      const p = snap.proxies[condition.iso];
      return Boolean(p && p.composite <= condition.threshold);
    }
    case "power_spread_gte":
      return snap.totalAbsA - snap.totalAbsB >= condition.threshold;
    case "power_spread_lte":
      return snap.totalAbsA - snap.totalAbsB <= condition.threshold;
    case "dimension_below": {
      const scores = condition.side === "A" ? snap.absA : snap.absB;
      return scores[condition.dim] < condition.threshold;
    }
  }
}

/**
 * Turn-Based Strategy Game-Mod Session SDK (v1.3 Route B).
 *
 * Wraps the pure v1.0 scoring engine into a stateful, reproducible session
 * supporting turn stepping, player/AI action injection, conditional threshold
 * triggers, undo history, and JSON save/load persistence.
 */
export class SimulationSession {
          scenario                    ;
          turn        ;
                   seed        ;
          rngState        ;
                   daysPerTurn        ;
                   evalOptions                   ;
          firedTriggerIds             ;
  /** Events present before the first turn. Play only appends after them. */
          openingEventCount        ;
          history                           = [];

  constructor(scenario                    , options                 = {}) {
    this.scenario = deepClone(scenario);
    this.turn = 0;
    this.seed = options.seed ?? 42;
    this.rngState = this.seed >>> 0;
    this.daysPerTurn = options.daysPerTurn ?? 30;
    this.evalOptions = options.evalOptions ?? {};
    this.firedTriggerIds = new Set        ();
    this.openingEventCount = this.scenario.events.length;
  }

  /** Advance internal deterministic PRNG and return a float in [0, 1). */
  random()         {
    const res = nextRandom(this.rngState);
    this.rngState = res.nextState;
    return res.value;
  }

  getTurn()         {
    return this.turn;
  }

  getScenario()                     {
    return deepClone(this.scenario);
  }

  getFiredTriggerIds()           {
    return [...this.firedTriggerIds];
  }

  getSnapshot()                {
    return evaluateScenarioAt(
      this.scenario,
      this.scenario.events.length - 1,
      this.evalOptions
    );
  }

          nextTurnDate()         {
    const last = this.scenario.events[this.scenario.events.length - 1];
    return addDaysIso(last.date, this.daysPerTurn);
  }

          actionToEvent(action            , date        , seq        )                    {
    const isA = action.actor === "A";
    const actorInfo = isA ? this.scenario.sideA : this.scenario.sideB;
    const rivalInfo = isA ? this.scenario.sideB : this.scenario.sideA;
    const regime = action.regime ?? "zero_sum";

    let dirA             = isA ? 1 : -1;
    let dirB             = isA ? -1 : 1;
    let sigA = isA ? 0.85 : 0.65;
    let sigB = isA ? 0.65 : 0.85;

    if (regime === "win_win") {
      dirA = 1;
      dirB = 1;
      sigA = isA ? 0.85 : 0.35;
      sigB = isA ? 0.35 : 0.85;
    } else if (regime === "lose_lose") {
      dirA = -1;
      dirB = -1;
      sigA = isA ? 0.45 : 0.85;
      sigB = isA ? 0.85 : 0.45;
    } else if (regime === "unilateral") {
      dirA = isA ? 1 : 0;
      dirB = isA ? 0 : 1;
      sigA = isA ? 0.90 : 0;
      sigB = isA ? 0 : 0.90;
    }

    const origin =
      action.targetProxyIso && this.scenario.proxies[action.targetProxyIso]
        ? action.targetProxyIso
        : actorInfo.iso;

    const proxyShifts =
      action.targetProxyIso &&
      this.scenario.proxies[action.targetProxyIso] &&
      ((action.dSec ?? 0) !== 0 || (action.dEco ?? 0) !== 0)
        ? [
            {
              iso: action.targetProxyIso,
              dSec: action.dSec ?? 0,
              dEco: action.dEco ?? 0,
            },
          ]
        : [];

    return {
      id: `T${this.turn}_${action.actor}_${seq}`,
      stage: `Turn ${this.turn}`,
      date,
      title: action.title,
      level: action.level ?? "L2",
      category: action.category ?? "game_action",
      regime,
      mag: Math.max(0.6, Math.min(1.5, action.mag ?? 1.15)),
      cred: Math.max(0.2, Math.min(1.0, action.cred ?? 0.95)),
      origin,
      arcs: [actorInfo.iso, rivalInfo.iso],
      impacts: [{ dim: action.dim, gamma: 1.0, dirA, sigA, dirB, sigB }],
      proxyShifts,
      perspectives: {
        a: `${this.scenario.sideA.name}視角：回合 ${this.turn} 戰略行動「${action.title}」（聚焦 ${action.dim}）。`,
        b: `${this.scenario.sideB.name}視角：針對回合 ${this.turn}「${action.title}」展開戰略評估與反制。`,
        n: `遊戲引擎結算：${actorInfo.name} 執行 ${action.dim} 行動（${regime}），已同步檢核條件觸發器。`,
      },
      sources: ["SimulationSession SDK"],
    };
  }

          evaluateTriggers(date        )                                                      {
    const triggers                    = this.scenario.triggers ?? [];
    if (triggers.length === 0) {
      return { firedIds: [], events: [] };
    }

    const snap = this.getSnapshot();
    const firedIds           = [];
    const events                      = [];

    for (const trg of triggers) {
      const once = trg.once ?? true;
      if (once && this.firedTriggerIds.has(trg.id)) continue;
      if (evaluateTriggerCondition(trg.condition, snap)) {
        const ev                    = {
          ...deepClone(trg.eventTemplate),
          id: `TRG_${trg.id}_T${this.turn}`,
          date,
        };
        this.scenario = injectEvent(this.scenario, ev);
        this.firedTriggerIds.add(trg.id);
        firedIds.push(trg.id);
        events.push(ev);
      }
    }

    return { firedIds, events };
  }

  /** Advance one turn, applying zero or more actions and evaluating scenario triggers. */
  stepTurn(actions               = [])                 {
    this.history.push(this.saveState());
    this.turn += 1;
    const turnDate = this.nextTurnDate();
    const injectedEvents                      = [];

    actions.forEach((act, idx) => {
      const ev = this.actionToEvent(act, turnDate, idx + 1);
      this.scenario = injectEvent(this.scenario, ev);
      injectedEvents.push(ev);
    });

    const trgRes = this.evaluateTriggers(turnDate);
    injectedEvents.push(...trgRes.events);

    return {
      turn: this.turn,
      date: turnDate,
      snapshot: this.getSnapshot(),
      firedTriggers: trgRes.firedIds,
      injectedEvents,
    };
  }

  /** Convenience helper to execute a single faction action as one turn. */
  applyAction(action            )                 {
    return this.stepTurn([action]);
  }

  /** Roll back the most recent turn. Returns false if no history remains. */
  undo()          {
    const prev = this.history.pop();
    if (!prev) return false;
    this.scenario = deepClone(prev.scenario);
    this.turn = prev.turn;
    this.rngState = prev.rngState;
    this.firedTriggerIds = new Set(prev.firedTriggerIds);
    return true;
  }

  /** Serialize full session state to a JSON-safe object for persistence. */
  saveState()                         {
    return {
      version: "1.3.0",
      turn: this.turn,
      seed: this.seed,
      rngState: this.rngState,
      daysPerTurn: this.daysPerTurn,
      firedTriggerIds: [...this.firedTriggerIds],
      openingEventCount: this.openingEventCount,
      scenario: deepClone(this.scenario),
    };
  }

  /** Evaluate current win/loss/ending state against configurable VictoryConfig thresholds. */
  evaluateOutcome(config                )              {
    return evaluateGameOutcome(
      this.scenario,
      this.getSnapshot(),
      this.turn,
      this.baselineSpread(),
      config
    );
  }

  /** A - B on the current date had no turn been played. */
          baselineSpread()         {
    const { events } = this.scenario;
    const opening = { ...this.scenario, events: events.slice(0, this.openingEventCount) };
    const snap = evaluateScenarioAt(opening, this.openingEventCount - 1, {
      ...this.evalOptions,
      asOf: events[events.length - 1].date,
    });
    return snap.totalAbsA - snap.totalAbsB;
  }

  /** Restore a previously saved session state. */
  static loadState(
    saved                        ,
    evalOptions                    = {}
  )                    {
    const session = new SimulationSession(saved.scenario, {
      seed: saved.seed,
      daysPerTurn: saved.daysPerTurn,
      evalOptions,
    });
    session.turn = saved.turn;
    session.rngState = saved.rngState;
    session.firedTriggerIds = new Set(saved.firedTriggerIds);
    session.openingEventCount =
      saved.openingEventCount ?? withoutPlayedEvents(saved.scenario).events.length;
    return session;
  }
}
