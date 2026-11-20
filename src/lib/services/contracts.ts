import type { AssessmentAttempt, StudyDocument, StudyOutput, Subject } from "@/types";
import type {
  AssessmentGenerateRequest, AssessmentGenerateResponse, AssessmentSubmitRequest, AssessmentSubmitResponse,
  CpieContext, CpieContextProvider, CpieContextQuery, CpieEventPublisher, ComegaEvent, DashboardQuery,
  DashboardResponse, LibraryCreateSubjectRequest, LibraryListRequest, LibraryListResponse,
  LibrarySaveOutputRequest, ServiceContext, ServiceResult, TutorRequest, TutorResponse,
} from "@/types/backend";

/** Domain service ports. Route handlers translate HTTP into these calls; implementations own business logic. */
export interface TutorService {
  respond(context: ServiceContext, request: TutorRequest): Promise<ServiceResult<TutorResponse>>;
}

export interface SubjectLibraryService {
  list(context: ServiceContext, request: LibraryListRequest): Promise<ServiceResult<LibraryListResponse>>;
  createSubject(context: ServiceContext, request: LibraryCreateSubjectRequest): Promise<ServiceResult<Subject>>;
  saveOutput(context: ServiceContext, request: LibrarySaveOutputRequest): Promise<ServiceResult<StudyOutput>>;
  uploadDocument(context: ServiceContext, subjectId: string, file: File): Promise<ServiceResult<StudyDocument>>;
}

export interface SkillAssessmentService {
  generate(context: ServiceContext, request: AssessmentGenerateRequest): Promise<ServiceResult<AssessmentGenerateResponse>>;
  submit(context: ServiceContext, request: AssessmentSubmitRequest): Promise<ServiceResult<AssessmentSubmitResponse>>;
  getAttempt(context: ServiceContext, attemptId: string): Promise<ServiceResult<AssessmentAttempt>>;
}

export interface DashboardService {
  getSummary(context: ServiceContext, query: DashboardQuery): Promise<ServiceResult<DashboardResponse>>;
}

/** Composition root injects CPIE ports into services. CPIE depends only on contracts, never section services. */
export interface CpiePorts { events: CpieEventPublisher; context: CpieContextProvider; }
export type { CpieContext, CpieContextQuery, CpieContextProvider, CpieEventPublisher, ComegaEvent, ServiceContext, ServiceResult };
