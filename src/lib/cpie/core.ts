import type { CpieContext, CpieContextQuery, CpieOrchestrationRequest, CpieOrchestrationResult, CpieUserContext, ComegaEvent, ServiceContext, ServiceResult } from "@/types/backend";
import type { CpieContextProvider, CpieEventPublisher } from "@/types/backend";
import type { DecisionMaker } from "@/lib/cpie/decision-response";
import type { IntelligenceEventRepository, IntelligenceInterpreter } from "@/lib/cpie/data-interpretation";

export interface CpieCoreDependencies {
  events: CpieEventPublisher & CpieContextProvider;
  repository: IntelligenceEventRepository;
  interpreter: IntelligenceInterpreter;
  decisions: DecisionMaker;
}
const failure = <T>(context: ServiceContext, code: "UNAUTHENTICATED" | "VALIDATION" | "INTERNAL", message: string): ServiceResult<T> => ({ ok: false, error: { code, message, requestId: context.requestId } });

/** Coordinates event intake, contextual reads, interpretation, decisions and results. No section-specific work is executed here. */
export class CpieCore {
  constructor(private readonly dependencies: CpieCoreDependencies) {}

  async acceptEvent(context: CpieUserContext, event: ComegaEvent): Promise<ServiceResult<void>> {
    if (!context.userId) return failure(context, "UNAUTHENTICATED", "Authenticated user context is required.");
    if (event.userId !== context.userId || event.section !== context.section || (context.subjectId && event.subjectId && context.subjectId !== event.subjectId)) return failure(context, "VALIDATION", "Event scope does not match authenticated context.");
    return this.dependencies.events.publish(context, event);
  }

  async getContext(context: CpieUserContext, query: CpieContextQuery): Promise<ServiceResult<CpieContext>> {
    if (!context.userId) return failure(context, "UNAUTHENTICATED", "Authenticated user context is required.");
    if (query.section !== context.section || (query.subjectId && context.subjectId && query.subjectId !== context.subjectId)) return failure(context, "VALIDATION", "Context query scope does not match request context.");
    return this.dependencies.events.getContext(context, query);
  }

  async orchestrate(request: CpieOrchestrationRequest): Promise<ServiceResult<CpieOrchestrationResult>> {
    const { context, event, query } = request;
    if (!context.userId) return failure(context, "UNAUTHENTICATED", "Authenticated user context is required.");
    if (event) {
      const accepted = await this.acceptEvent(context, event);
      if (!accepted.ok) return accepted;
    }
    const scopedQuery = query ?? { section: context.section, subjectId: context.subjectId, topic: context.topic };
    const contextual = await this.getContext(context, scopedQuery);
    if (!contextual.ok) return contextual;
    const events = (await this.dependencies.repository.listRecent(context, 200))
      .filter((item) => item.userId === context.userId && (!context.subjectId || !item.subjectId || item.subjectId === context.subjectId));
    const interpreted = await this.dependencies.interpreter.interpret(context, events);
    if (interpreted.userId !== context.userId) return failure(context, "INTERNAL", "Interpreter returned intelligence for a different user.");
    const decisions = await this.dependencies.decisions.decide(context, interpreted);
    const safeDecisions = decisions.filter((decision) => decision.userId === context.userId
      && decision.sourceSignalKeys.length > 0
      && decision.sourceSignalKeys.every((key) => interpreted.signals.some((signal) => signal.key === key)));
    return { ok: true, data: { userId: context.userId, interpreted, decisions: safeDecisions, context: contextual.data } };
  }
}
