export * from "./types.ts";
export {
  DIMENSIONS,
  DIMENSION_IDS,
  LEVEL_CONFIG,
  saturationFactor,
  daysBetween,
  evaluateScenarioAt,
  evaluateFullTimeline,
  injectEvent,
} from "./engine.ts";
export {
  evaluateClosedLoopTimeline,
  runBacktestBenchmark,
  runMetaCalibration,
} from "./calibration.ts";
export { estimateTrend, historyFromData, runRelativeBenchmark } from "./benchmark.ts";
export { runTensionBenchmark } from "./tension.ts";
export type { CalibrationOptions } from "./calibration.ts";
export { compareScenarios } from "./comparison.ts";
export {
  SimulationSession,
  withoutPlayedEvents,
  evaluateTriggerCondition,
  nextRandom,
} from "./session.ts";
export type { SessionOptions } from "./session.ts";
export {
  SwingProxyBot,
  WeakestDimensionBot,
  runAutoMatch,
} from "./bots.ts";
export type {
  AutoMatchSummary,
  BotDecisionContext,
  BotPolicy,
} from "./bots.ts";
export {
  ACTION_CARDS,
  buildActionFromCard,
  evaluateGameOutcome,
  getActionCard,
} from "./game_rules.ts";
export type {
  ActionCardDefinition,
  ActionCardId,
  EndingType,
  GameOutcome,
  VictoryConfig,
} from "./game_rules.ts";
export {
  buildBranchScenario,
  evaluateRegionalBlocs,
  evaluateScenarioBranches,
} from "./multipolar.ts";
