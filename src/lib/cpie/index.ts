export * from "./intelligence-sharing";
export * from "./data-interpretation";
export * from "./decision-response";
export * from "./core";
export * from "./learning-insights";

import { CpieCore } from "./core";
import { DeterministicDataInterpreter } from "./data-interpretation";
import { DefaultDecisionMaker } from "./decision-response";
import { intelligenceSharing } from "./intelligence-sharing";

/** Default in-memory Phase 1 composition. Replace providers through CpieCoreDependencies in tests. */
export const cpie = new CpieCore({
  events: intelligenceSharing,
  repository: intelligenceSharing,
  interpreter: new DeterministicDataInterpreter(),
  decisions: new DefaultDecisionMaker(),
});
