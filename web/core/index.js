// Auto-generated from packages/core/src by scripts/build_web.mjs — DO NOT EDIT DIRECTLY.
export * from "./types.js";
export {
  DIMENSIONS,
  DIMENSION_IDS,
  LEVEL_CONFIG,
  saturationFactor,
  daysBetween,
  evaluateScenarioAt,
  evaluateFullTimeline,
  injectEvent,
} from "./engine.js";
export {
  evaluateClosedLoopTimeline,
  runBacktestBenchmark,
  runMetaCalibration,
} from "./calibration.js";
export { estimateTrend, historyFromData, runRelativeBenchmark } from "./benchmark.js";
export { runTensionBenchmark } from "./tension.js";
                                                           
export { compareScenarios } from "./comparison.js";
export {
  SimulationSession,
  withoutPlayedEvents,
  evaluateTriggerCondition,
  nextRandom,
} from "./session.js";
                                                   
export {
  SwingProxyBot,
  WeakestDimensionBot,
  runAutoMatch,
} from "./bots.js";
             
                   
                     
            
                   
export {
  ACTION_CARDS,
  buildActionFromCard,
  evaluateGameOutcome,
  getActionCard,
} from "./game_rules.js";
             
                       
               
             
              
                
                         
export {
  buildBranchScenario,
  evaluateRegionalBlocs,
  evaluateScenarioBranches,
} from "./multipolar.js";
