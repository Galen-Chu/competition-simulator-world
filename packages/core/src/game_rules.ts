import { DIMENSION_IDS } from "./engine.ts";
import type {
  DimensionId,
  EventLevel,
  GameAction,
  GameRegime,
  PowerSnapshot,
  ScenarioDefinition,
} from "./types.ts";

export type ActionCardId =
  | "tech_breakthrough"
  | "supply_chain_fortify"
  | "energy_resilience"
  | "strategic_deterrence"
  | "proxy_courtship"
  | "sanction_embargo"
  | "cognitive_resilience";

export interface ActionCardDefinition {
  id: ActionCardId;
  name: string;
  apCost: number;
  dim: DimensionId;
  level: EventLevel;
  regime: GameRegime;
  mag: number;
  requiresProxy?: boolean;
  dSec?: number;
  dEco?: number;
  description: string;
}

export const ACTION_CARDS: readonly ActionCardDefinition[] = [
  {
    id: "tech_breakthrough",
    name: "前沿科技與太空投資",
    apCost: 2,
    dim: "D1",
    level: "L3",
    regime: "win_win",
    mag: 1.15,
    description: "投入 AI、晶片、量子或低軌星座研發，穩定擴大己方 D1 領先。",
  },
  {
    id: "supply_chain_fortify",
    name: "戰略供應鏈自主強化",
    apCost: 2,
    dim: "D2",
    level: "L2",
    regime: "unilateral",
    mag: 1.35,
    description: "單邊補強本土製造、造船或原料藥產能，不引發雙輸反噬。",
  },
  {
    id: "energy_resilience",
    name: "能源電網與關鍵礦產",
    apCost: 1,
    dim: "D3",
    level: "L2",
    regime: "unilateral",
    mag: 1.15,
    description: "強化核電、特高壓電網或能源儲備，低成本穩固 D3 基本盤。",
  },
  {
    id: "strategic_deterrence",
    name: "軍事威懾與軌道部署",
    apCost: 2,
    dim: "D4",
    level: "L2",
    regime: "zero_sum",
    mag: 1.3,
    description: "擴張遠程投送、無人軍團或軍事太空能力，直接拉開 D4 淨差。",
  },
  {
    id: "proxy_courtship",
    name: "拉攏關鍵代理國",
    apCost: 1,
    dim: "D4",
    level: "L2",
    regime: "zero_sum",
    mag: 0.95,
    requiresProxy: true,
    dSec: 14,
    dEco: 12,
    description: "針對指定代理國提供安全與經貿誘因，透過單一管道槓桿回灌本體。",
  },
  {
    id: "sanction_embargo",
    name: "出口管制與關稅反制",
    apCost: 2,
    dim: "D2",
    level: "L3",
    regime: "lose_lose",
    mag: 1.1,
    description: "典型雙輸消耗牌：重創對手 D2（高折損），但己方亦需承擔反噬代價。",
  },
  {
    id: "cognitive_resilience",
    name: "軟實力敘事與防災韌性",
    apCost: 1,
    dim: "D6",
    level: "L2",
    regime: "zero_sum",
    mag: 1.1,
    description: "提升媒體資通訊影響力與災害應變韌性，鞏固內部穩定（D6）。",
  },
] as const;

export function getActionCard(cardId: ActionCardId): ActionCardDefinition {
  const found = ACTION_CARDS.find((c) => c.id === cardId);
  if (!found) {
    throw new Error(`Unknown action card: ${cardId}`);
  }
  return found;
}

/**
 * Convert a high-level ActionCardId into a GameAction executable by SimulationSession.
 */
export function buildActionFromCard(
  cardId: ActionCardId,
  actor: "A" | "B",
  scenario: ScenarioDefinition,
  turn: number,
  targetProxyIso?: string
): GameAction {
  const card = getActionCard(cardId);
  const actorName = actor === "A" ? scenario.sideA.name : scenario.sideB.name;
  const sign = actor === "A" ? 1 : -1;
  const proxyIso =
    card.requiresProxy
      ? targetProxyIso && scenario.proxies[targetProxyIso]
        ? targetProxyIso
        : scenario.defaultCountry
      : undefined;
  const proxyLabel =
    proxyIso && scenario.proxies[proxyIso] ? ` → ${scenario.proxies[proxyIso].name}` : "";

  return {
    actor,
    title: `${actorName}：${card.name}${proxyLabel} (T${turn})`,
    dim: card.dim,
    level: card.level,
    category: `card_${card.id}`,
    regime: card.regime,
    mag: card.mag,
    targetProxyIso: proxyIso,
    dSec: card.dSec ? sign * card.dSec : 0,
    dEco: card.dEco ? sign * card.dEco : 0,
  };
}

export interface VictoryConfig {
  /** Maximum turns before final scoring settlement (default: 8). */
  maxTurns?: number;
  /** Points a side must add to its relative position through play for Hegemony Victory (default: 1.75). */
  hegemonyGain?: number;
  /** First turn on which Hegemony Victory can be declared (default: 3). */
  hegemonyMinTurn?: number;
  /** Smaller gains than this at the turn limit count as a draw (default: 0.5). */
  stalemateGain?: number;
  /** If either superpower's composite or D6 resilience falls below this threshold, triggers Systemic Collapse (default: 52.0). */
  collapseThreshold?: number;
  /** Fraction of non-core proxies strongly aligned (>=35 or <=-35) triggering Coalition Lock Victory (default: 0.78). */
  coalitionRatio?: number;
}

export type EndingType =
  | "ongoing"
  | "hegemony"
  | "systemic_collapse"
  | "coalition_lock"
  | "turn_limit_lead"
  | "cold_stalemate";

export interface GameOutcome {
  isOver: boolean;
  winner: "A" | "B" | "DRAW" | null;
  endingId: EndingType;
  title: string;
  summary: string;
  metrics: {
    turn: number;
    maxTurns: number;
    spread: number;
    /** Change in A - B caused by play: positive favors A, negative favors B. */
    gain: number;
    alignedRatioA: number;
    alignedRatioB: number;
    minDimA: number;
    minDimB: number;
  };
}

/**
 * Evaluate win/loss/stalemate conditions for a Playable Grand-Strategy session.
 *
 * `baselineSpread` is what A - B would be on the same date had nobody acted. Scenarios can
 * open with a wide gap, and that gap moves by itself as old events fade, so hegemony and the
 * turn-limit settlement count only what play added.
 * `SimulationSession.evaluateOutcome` supplies it.
 */
export function evaluateGameOutcome(
  scenario: ScenarioDefinition,
  snapshot: PowerSnapshot,
  turn: number,
  baselineSpread: number,
  config: VictoryConfig = {}
): GameOutcome {
  const maxTurns = config.maxTurns ?? 8;
  const hegemonyGain = config.hegemonyGain ?? 1.75;
  const hegemonyMinTurn = config.hegemonyMinTurn ?? 3;
  const stalemateGain = config.stalemateGain ?? 0.5;
  const collapseThreshold = config.collapseThreshold ?? 52.0;
  const coalitionRatio = config.coalitionRatio ?? 0.78;

  const spread = snapshot.totalAbsA - snapshot.totalAbsB;
  const gain = spread - baselineSpread;
  const nonCore = Object.values(snapshot.proxies).filter((p) => !p.core);
  const alignedA = nonCore.filter((p) => p.composite >= 35).length;
  const alignedB = nonCore.filter((p) => p.composite <= -35).length;
  const alignedRatioA = nonCore.length > 0 ? alignedA / nonCore.length : 0;
  const alignedRatioB = nonCore.length > 0 ? alignedB / nonCore.length : 0;

  const minDimA = Math.min(...DIMENSION_IDS.map((d) => snapshot.absA[d]));
  const minDimB = Math.min(...DIMENSION_IDS.map((d) => snapshot.absB[d]));

  const metrics = {
    turn,
    maxTurns,
    spread,
    gain,
    alignedRatioA,
    alignedRatioB,
    minDimA,
    minDimB,
  };

  // 1. Systemic Collapse check (after turn >= 1)
  if (turn >= 1) {
    const collapseA =
      snapshot.totalAbsA < collapseThreshold || snapshot.absA.D6 < collapseThreshold;
    const collapseB =
      snapshot.totalAbsB < collapseThreshold || snapshot.absB.D6 < collapseThreshold;

    if (collapseA && !collapseB) {
      return {
        isOver: true,
        winner: "B",
        endingId: "systemic_collapse",
        title: `${scenario.sideB.name} 勝出：對手體制失衡崩解`,
        summary: `${scenario.sideA.name} 綜合實力或內部韌性（D6）跌破 ${collapseThreshold} 臨界值，重演冷戰式內部耗竭結局。`,
        metrics,
      };
    }
    if (collapseB && !collapseA) {
      return {
        isOver: true,
        winner: "A",
        endingId: "systemic_collapse",
        title: `${scenario.sideA.name} 勝出：對手體制失衡崩解`,
        summary: `${scenario.sideB.name} 綜合實力或內部韌性（D6）跌破 ${collapseThreshold} 臨界值，難以維持全球兩極對抗開銷。`,
        metrics,
      };
    }

    // 2. Decisive Hegemony Victory: the gap moved far enough through play
    if (turn >= hegemonyMinTurn && Math.abs(gain) >= hegemonyGain) {
      const winner: "A" | "B" = gain > 0 ? "A" : "B";
      const winName = winner === "A" ? scenario.sideA.name : scenario.sideB.name;
      return {
        isOver: true,
        winner,
        endingId: "hegemony",
        title: `${winName} 達成壓倒性霸權結局`,
        summary: `到第 ${turn} 回合，靠對局行動把差距往己方推進 ${Math.abs(gain).toFixed(2)} 分，跨過 ${hegemonyGain} 分霸權門檻。`,
        metrics,
      };
    }

    // 3. Coalition Lock Victory (requires >= 4 non-core proxies)
    if (nonCore.length >= 4 && (alignedRatioA >= coalitionRatio || alignedRatioB >= coalitionRatio)) {
      const winner: "A" | "B" = alignedRatioA >= coalitionRatio ? "A" : "B";
      const winName = winner === "A" ? scenario.sideA.name : scenario.sideB.name;
      const pct = Math.round((winner === "A" ? alignedRatioA : alignedRatioB) * 100);
      return {
        isOver: true,
        winner,
        endingId: "coalition_lock",
        title: `${winName} 達成全球同盟圍堵結局`,
        summary: `成功將 ${pct}% 關鍵代理節點納入己方陣營（門檻 ${Math.round(coalitionRatio * 100)}%），徹底鎖定外交與航道版圖。`,
        metrics,
      };
    }
  }

  // 4. Turn-limit settlement
  if (turn >= maxTurns) {
    if (Math.abs(gain) < stalemateGain) {
      return {
        isOver: true,
        winner: "DRAW",
        endingId: "cold_stalemate",
        title: "雙極長期僵持結局（新冷戰均勢）",
        summary: `歷經 ${maxTurns} 回合博弈，雙方行動只讓差距移動 ${Math.abs(gain).toFixed(2)} 分，未達 ${stalemateGain} 分，形成高度對沖的長期雙極格局。`,
        metrics,
      };
    }
    const winner: "A" | "B" = gain > 0 ? "A" : "B";
    const winName = winner === "A" ? scenario.sideA.name : scenario.sideB.name;
    return {
      isOver: true,
      winner,
      endingId: "turn_limit_lead",
      title: `${winName} 取得戰略優勢結局`,
      summary: `${maxTurns} 回合結算時，靠對局行動把差距往己方推進 ${Math.abs(gain).toFixed(2)} 分，掌握下一階段規則制定權。`,
      metrics,
    };
  }

  return {
    isOver: false,
    winner: null,
    endingId: "ongoing",
    title: `對局進行中（第 ${turn} / ${maxTurns} 回合）`,
    summary: `目前淨差 ${spread >= 0 ? "+" : ""}${spread.toFixed(1)} 分，尚無任一方觸發終局條件。`,
    metrics,
  };
}
