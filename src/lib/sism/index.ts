/**
 * SISM — Series of Intelligence Systems Modules
 *
 * Step-2 exports. Systems are created through factories so each one can later
 * be replaced or tested in isolation without touching the Orchestrator.
 */

export { createNLPSystem } from "./nlp";
export { createContextAwarenessSystem } from "./context";
export { createMemorySystem, saveConversationSummary } from "./memory";
export { createKnowledgeSystem } from "./knowledge";
export { createImageRetrievalSystem } from "./image-search";
export { classifyImagePermission } from "./image-permission";
export { isVisuallyRelevant } from "./visual-relevance";
export { createResponseArchitectureSystem } from "./planner";
export { createPersonalityAdaptationSystem } from "./personality";
export { createIntelligenceSystem } from "./intelligence";
export { createValidatorSystem } from "./validator";
export { createSISMOrchestrator } from "./orchestrator";
export { createProviderGateway, CHEAP_FIRST_MODELS } from "./gateway";
export { createTtlCache } from "./cache";
export { createRateLimiter } from "./limits";
export { DEFAULT_SISM_CONFIG } from "./config";

export type { SISMOrchestratorDependencies } from "./orchestrator";
export type * from "@/types/sism";
