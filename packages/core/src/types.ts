/**
 * Core data model types for the Bipolar Geopolitics & Rivalry Engine (v1.0).
 *
 * Designed to be UI-agnostic and reusable across:
 * 1. Real-world geopolitical tracking (e.g., US-China, US-USSR Cold War)
 * 2. Strategy game mods / turn-based or real-time scenario simulations
 */

export type DimensionId = "D1" | "D2" | "D3" | "D4" | "D5" | "D6";

export type EventLevel = "L1" | "L2" | "L3" | "L4";

export type GameRegime = "zero_sum" | "lose_lose" | "win_win" | "unilateral";

export type DimensionScores = Record<DimensionId, number>;

export interface DimensionDefinition {
  id: DimensionId;
  short: string;
  name: string;
}

export interface SuperpowerActor {
  iso: string;
  name: string;
  short: string;
  color: string;
}

export interface ProxyCountryDefinition {
  name: string;
  region: string;
  /** Security alignment axis: -100 (strongly Side B) to +100 (strongly Side A). */
  a_sec: number;
  /** Economic/supply-chain alignment axis: -100 (strongly Side B) to +100 (strongly Side A). */
  a_eco: number;
  /** Present if this entity is one of the two core bipolar actors. */
  core?: "A" | "B";
  /** Strategic leverage multipliers mapping proxy shifts into core superpower dimensions. */
  lev: DimensionScores;
}

export interface ProxyCountryRuntime extends ProxyCountryDefinition {
  composite: number;
  hedgingTension: number;
  recentShift: {
    eventId: string;
    title: string;
    dSec: number;
    dEco: number;
  } | null;
}

export interface EventDimensionImpact {
  dim: DimensionId;
  /** Cross-dimension energy share; all impacts in an event should sum to 1.0. */
  gamma: number;
  /** Direction for Side A: -1, 0, or +1. */
  dirA: -1 | 0 | 1;
  /** Asymmetric absorption intensity for Side A in [0, 1]. */
  sigA: number;
  /** Direction for Side B: -1, 0, or +1. */
  dirB: -1 | 0 | 1;
  /** Asymmetric absorption intensity for Side B in [0, 1]. */
  sigB: number;
}

export interface ProxyAlignmentShift {
  iso: string;
  dSec: number;
  dEco: number;
}

export interface EventPerspectives {
  a: string;
  b: string;
  n: string;
}

export interface GeopoliticalEvent {
  id: string;
  stage?: string;
  date: string; // ISO YYYY-MM-DD
  title: string;
  level: EventLevel;
  category: string;
  regime: GameRegime;
  /** Event scale multiplier in [0.6, 1.5]. */
  mag: number;
  /** Credibility / certainty factor in [0.2, 1.0]. */
  cred: number;
  /** Marks a periodic hard-data re-anchoring checkpoint (triggers absorption attenuation). */
  isAnchor?: boolean;
  origin: string;
  arcs?: string[];
  impacts: EventDimensionImpact[];
  proxyShifts?: ProxyAlignmentShift[];
  perspectives: EventPerspectives;
  sources?: string[];
  /** Links to the reports behind an event promoted from the news inbox. */
  sourceUrls?: string[];
}

export interface CalibrationCategoryItem {
  cat: string;
  /** Accumulated decayed news prediction contribution for this category. */
  contrib: number;
  /** Prior weight multiplier before update (typically 1.00, bounded in [0.70, 1.30]). */
  wOld: number;
  /** Hard-data absorption rate in [0, 1] (1.0 = fully absorbed; 0.6 = 40% carried forward). */
  absRate: number;
}

export interface CalibrationScenarioConfig {
  period: string;
  targetLabel: string;
  b0: number;
  bObsDefault: number;
  items: CalibrationCategoryItem[];
}

/**
 * Slow structural change that news events do not carry, estimated from annual data.
 * Applied from `startDate` on and split evenly between the two sides.
 */
export interface ScenarioTrend {
  startDate: string;
  /** First and last data year of the estimate. */
  estimatedFrom: [number, number];
  source: string;
  /** Yearly change of the A-minus-B score gap; omitted dimensions have no trend. */
  gapPerYear: Partial<DimensionScores>;
}

/**
 * Long-term change taken from recorded annual data, for scenarios set in the past.
 * These are records, not forecasts. Dimensions without data are omitted.
 */
export interface ScenarioHistory {
  source: string;
  /** Change of the A-minus-B score gap by the end of each year, per dimension. */
  gapChange: Partial<Record<DimensionId, Record<string, number>>>;
}

export interface ScenarioDefinition {
  id: string;
  schemaVersion: string;
  name: string;
  description?: string;
  sideA: SuperpowerActor;
  sideB: SuperpowerActor;
  defaultCountry: string;
  baseScores: {
    A: DimensionScores;
    B: DimensionScores;
  };
  /** A scenario has either a trend or a history. */
  trend?: ScenarioTrend;
  history?: ScenarioHistory;
  proxies: Record<string, ProxyCountryDefinition>;
  events: GeopoliticalEvent[];
  calibration?: CalibrationScenarioConfig;
  groundTruthAnchors?: GroundTruthAnchor[];
  triggers?: ScenarioTrigger[];
  visualLayers?: ScenarioVisualLayers;
  networkLinks?: ProxyNetworkLink[];
  regionalBlocs?: RegionalBlocDefinition[];
  branches?: ScenarioBranch[];
}

export interface EvaluationOptions {
  /** Custom user or game-mod dimension weights (defaults to equal 1.0 across D1-D6). */
  dimensionWeights?: Partial<DimensionScores>;
  /** Learned event-category multipliers w_cat (from meta-calibration). */
  categoryWeights?: Record<string, number>;
  /** Proxy leverage global scaling factor (default 0.65). */
  proxyLeverageScale?: number;
  /** ISO date to score at, if later than the selected event (default: the event's own date). */
  asOf?: string;
}

export interface EventDimensionBreakdown {
  dim: DimensionId;
  gamma: number;
  rawA: number;
  rawB: number;
  absA: number;
  absB: number;
  dampedA: boolean;
  dampedB: boolean;
}

export interface ProxySpilloverBreakdown {
  iso: string;
  name: string;
  dSec: number;
  dEco: number;
  dComp: number;
  fbDims: Partial<DimensionScores>;
}

export interface EventBreakdown {
  dims: EventDimensionBreakdown[];
  proxyFeedback: ProxySpilloverBreakdown[];
  contagionEvents?: ProxyContagionEvent[];
  totA: number;
  totB: number;
}

export interface PowerSnapshot {
  idx: number;
  event: GeopoliticalEvent;
  breakdown: EventBreakdown;
  lastAnchorDate: string;
  /** Soft-capped absolute scores (0-100) per dimension. */
  absA: DimensionScores;
  absB: DimensionScores;
  /** Part of the A-minus-B gap that comes from the trend or history, already included above. */
  strengthGap: DimensionScores;
  /**
   * Long-term strength: base scores plus trend or history, without any news. This is the part that
   * can be checked against annual data. News shock is the combined score minus strength.
   */
  strengthA: DimensionScores;
  strengthB: DimensionScores;
  totalStrengthA: number;
  totalStrengthB: number;
  /** Short-term pressure from events; not a forecast of national strength. */
  totalShockA: number;
  totalShockB: number;
  /** Weighted composite absolute scores (0-100). */
  totalAbsA: number;
  totalAbsB: number;
  /** Uncapped relative momentum indices anchored at Base = 100. */
  relIdxA: number;
  relIdxB: number;
  proxies: Record<string, ProxyCountryRuntime>;
}

export interface CalibrationWeightUpdate {
  cat: string;
  contrib: number;
  wOld: number;
  wNew: number;
  deltaPct: number;
  absRate: number;
}

export interface CalibrationResult {
  period: string;
  targetLabel: string;
  b0: number;
  dnPred: number;
  bPred: number;
  bObs: number;
  dBObs: number;
  residual: number;
  updates: CalibrationWeightUpdate[];
}

export interface CrossEraComparison {
  modernSpread: number;
  benchmarkSpread: number;
  modernHedgingCount: number;
  benchmarkHedgingCount: number;
  modernLoseLosePct: number;
  benchmarkLoseLosePct: number;
  dimensionGaps: Array<{
    dim: DimensionId;
    modernGap: number;
    benchmarkGap: number;
    divergence: number;
  }>;
  /** Cosine similarity [-1, 1] between the 6D net-gap profiles of the two eras. */
  gapCosineSimilarity: number;
}

export interface GroundTruthAnchor {
  eventId: string;
  date: string;
  side: "A" | "B";
  dim: DimensionId;
  observedScore: number;
  source?: string;
}

export interface ClosedLoopAnchorDiagnostic {
  eventId: string;
  date: string;
  side: "A" | "B";
  dim: DimensionId;
  observedScore: number;
  baselinePred: number;
  calibratedPred: number;
  baselineError: number;
  calibratedError: number;
  weightsAfter: Record<string, number>;
}

export interface ClosedLoopBacktestResult {
  scenarioId: string;
  anchorCount: number;
  baselineRmse: number;
  calibratedRmse: number;
  baselineMae: number;
  calibratedMae: number;
  rmseImprovementPct: number;
  finalCategoryWeights: Record<string, number>;
  diagnostics: ClosedLoopAnchorDiagnostic[];
}

export type TriggerCondition =
  | { kind: "proxy_tension_gte"; iso: string; threshold: number }
  | { kind: "proxy_composite_gte"; iso: string; threshold: number }
  | { kind: "proxy_composite_lte"; iso: string; threshold: number }
  | { kind: "power_spread_gte"; threshold: number }
  | { kind: "power_spread_lte"; threshold: number }
  | { kind: "dimension_below"; side: "A" | "B"; dim: DimensionId; threshold: number };

export interface ScenarioTrigger {
  id: string;
  name: string;
  once?: boolean;
  condition: TriggerCondition;
  eventTemplate: Omit<GeopoliticalEvent, "id" | "date">;
}

export interface OrbitalRingDef {
  side: "A" | "B";
  r: number;
  inc: number;
  raan: number;
  count: number;
  speed: number;
  color: string;
}

export interface OrbitalStationDef {
  name: string;
  side: "A" | "B";
  r: number;
  inc: number;
  raan: number;
  speed: number;
  phase: number;
  desc: string;
}

export interface PolarSiteDef {
  id: string;
  name: string;
  pole: "N" | "S";
  lon: number;
  lat: number;
  side: "A" | "B" | "H";
  desc: string;
}

export interface ChokepointDef {
  id: string;
  name: string;
  xy: [number, number];
}

export interface ScenarioVisualLayers {
  chokepoints?: ChokepointDef[];
  polarSites?: PolarSiteDef[];
  orbitalLayers?: {
    statA: string;
    statB: string;
    leo: OrbitalRingDef[];
    meo: OrbitalRingDef[];
    stations: OrbitalStationDef[];
  };
}

export interface GameAction {
  actor: "A" | "B";
  title: string;
  dim: DimensionId;
  level?: EventLevel;
  category?: string;
  regime?: GameRegime;
  mag?: number;
  cred?: number;
  targetProxyIso?: string;
  dSec?: number;
  dEco?: number;
}

export interface TurnStepResult {
  turn: number;
  date: string;
  snapshot: PowerSnapshot;
  firedTriggers: string[];
  injectedEvents: GeopoliticalEvent[];
}

export interface SerializedSessionState {
  version: string;
  turn: number;
  seed: number;
  rngState: number;
  daysPerTurn: number;
  firedTriggerIds: string[];
  /** Events present before the first turn; absent in older saves. */
  openingEventCount?: number;
  scenario: ScenarioDefinition;
}

export type ContagionChannel = "supply_chain" | "security" | "energy" | "finance";

export interface ProxyNetworkLink {
  from: string;
  to: string;
  channel: ContagionChannel;
  /** Propagation multiplier in (0, 0.6]. */
  weight: number;
  label: string;
}

export interface ProxyContagionEvent {
  from: string;
  to: string;
  toName: string;
  channel: ContagionChannel;
  label: string;
  dSec: number;
  dEco: number;
}

export interface RegionalBlocDefinition {
  id: string;
  name: string;
  members: string[];
  color: string;
  description?: string;
}

export interface RegionalBlocMetrics {
  id: string;
  name: string;
  color: string;
  memberCount: number;
  members: string[];
  avgSec: number;
  avgEco: number;
  avgComposite: number;
  avgHedgingTension: number;
  /** Third-pole strategic autonomy index in [0, 100]. */
  autonomyIndex: number;
  stance: "Pro-A" | "Pro-B" | "Strategic Hedging (Third Pole)" | "Balanced";
}

export interface ScenarioBranch {
  id: string;
  name: string;
  /** Prior scenario probability in (0, 1]. */
  probability: number;
  color: string;
  summary: string;
  /** Event ID in the base scenario where this future branch forks. */
  forkFromEventId: string;
  events: GeopoliticalEvent[];
}

export interface BranchEvaluationResult {
  branchId: string;
  name: string;
  probability: number;
  color: string;
  summary: string;
  forkFromEventId: string;
  timeline: PowerSnapshot[];
  finalSnapshot: PowerSnapshot;
  finalSpread: number;
  finalHedgingCount: number;
  regionalBlocs: RegionalBlocMetrics[];
}

export interface ScenarioTreeSummary {
  scenarioId: string;
  branchCount: number;
  expectedFinalSpread: number;
  /** Part of `expectedFinalSpread` that comes from long-term strength. */
  expectedStrengthSpread: number;
  expectedAbsA: number;
  expectedAbsB: number;
  spreadRange: { min: number; max: number };
  branches: BranchEvaluationResult[];
}




/** One annual data series for both sides, in the same unit. */
export interface BenchmarkIndicator {
  id: string;
  dim: DimensionId;
  label: string;
  unit: string;
  source: string;
  sourceUrl: string;
  valuesA: Record<string, number>;
  valuesB: Record<string, number>;
}

/** Raw annual data behind a `ScenarioHistory`. */
export interface HistoryData {
  scenarioId: string;
  retrievedAt: string;
  pointsPerLog: number;
  indicators: BenchmarkIndicator[];
}

/** Real-world data that a scenario's score changes are checked against. */
export interface RelativeBenchmark {
  scenarioId: string;
  retrievedAt: string;
  baseYear: number;
  /** First and last data year used to estimate the long-term trend. */
  trendYears: [number, number];
  /** Score points per unit change in ln(A / B); an assumption, not an estimate. */
  pointsPerLog: number;
  indicators: BenchmarkIndicator[];
}

export interface RelativeBenchmarkPoint {
  indicatorId: string;
  dim: DimensionId;
  year: number;
  observedChange: number;
  /** Change of long-term strength, the score that is meant to match the data. */
  strengthChange: number;
  /** News shock at the end of the year, for comparison only. */
  newsChange: number;
  combinedChange: number;
  /** Whether long-term strength moved in the same direction as the data. */
  directionMatches: boolean;
}

export interface RelativeBenchmarkResult {
  scenarioId: string;
  points: RelativeBenchmarkPoint[];
  strengthRmse: number;
  newsRmse: number;
  combinedRmse: number;
  /** Error of a forecast in which nothing ever changes. */
  noChangeRmse: number;
  directionHits: number;
  /** Whether long-term strength has a smaller error than the no-change forecast. */
  beatsNoChange: boolean;
}

/** `weak` covers borderline results, which can flip with small choices of method. */
export type EvidenceStrength = "clear" | "weak" | "none";

/** Monthly index of real-world tension that news pressure is compared with. */
export interface TensionBenchmark {
  scenarioId: string;
  label: string;
  series: string;
  unit: string;
  source: string;
  sourceUrl: string;
  license: string;
  retrievedAt: string;
  /** Index value by month (YYYY-MM). */
  values: Record<string, number>;
}

export interface TensionBenchmarkResult {
  scenarioId: string;
  months: string[];
  index: number[];
  /** Decayed event strength at the end of each month. */
  pressure: number[];
  levelCorrelation: number;
  /** Share of shifted event dates that correlate at least as well; small means real. */
  levelPlaceboShare: number;
  eventCount: number;
  /** Mean rise of the index around events, and around any month, in percent. */
  eventRisePct: number;
  typicalRisePct: number;
  timingPlaceboShare: number;
  levelEvidence: EvidenceStrength;
  timingEvidence: EvidenceStrength;
}
