import { mkdir, writeFile } from 'node:fs/promises';
import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  AdminBulkExerciseStatusInput,
  AdminBulkExerciseStatusResponse,
  AdminChildCreateInput,
  AdminChildDetail360Response,
  AdminChildPlanInput,
  AdminChildSummary,
  AdminChildUpdateInput,
  AdminExerciseInput,
  AdminExerciseResponse,
  AdminExerciseStatusInput,
  AdminOverviewResponse,
  AdminUserCreateInput,
  AdminUserSummary,
  AdminUserUpdateInput,
  AiContentDraftContractInput,
  AiContentDraftResponse,
  AiFilterSuggestContractInput,
  AiFilterSuggestResponse,
  AiHelpQueryContractInput,
  AiHelpQueryResponse,
  AiMascotLinesContractInput,
  AiMascotLinesResponse,
  AiWeeklySummaryContractInput,
  AiWeeklySummaryResponse,
  ChildAssentInput,
  ChildAssentResponse,
  CompleteDailyTurnInput,
  CompleteDailyTurnResponse,
  ContentReviewDecisionInput,
  ContentReviewQueueQuery,
  ContentReviewQueueResponse,
  ContentSampleBatchGradeInput,
  ContentSampleBatchItem,
  ContentSampleBatchListResponse,
  CreateChildInput,
  DailyPathResponse,
  DailyPathTurn,
  DailyPathUnit,
  DeleteAccountResponse,
  DeviceSessionItem,
  EmailDeliveryLogPageResponse,
  EmailDeliveryLogQuery,
  EmailOtpToggleInput,
  EmailOtpToggleResponse,
  ExerciseCatalogPageResponse,
  ExerciseCatalogQuery,
  GameContentResponse,
  GameSessionCreateInput,
  GameSessionResponse,
  GameSummaryResponse,
  GameVoiceTurnResponse,
  GuardianDataExportResponse,
  InvitationAcceptInput,
  InvitationAcceptedResponse,
  InvitationCreateInput,
  InvitationCreatedResponse,
  LearnerProfile,
  OpsMetricsResponse,
  OtpAuthResultResponse,
  OtpCancelInput,
  OtpEmailChangeConfirmInput,
  OtpEmailChangeRequestInput,
  OtpIssuedResponse,
  OtpLoginInput,
  OtpLoginVerifyInput,
  OtpPasswordResetConfirmInput,
  OtpPasswordResetRequestInput,
  OtpRegisterInput,
  OtpResendInput,
  OtpVerifyInput,
  PasswordChangeInput,
  PasswordResetIssueInput,
  PasswordResetIssuedResponse,
  PasswordResetRedeemInput,
  PasswordResetRedeemedResponse,
  PracticePlanInput,
  PracticePlanResponse,
  PracticeScheduleInput,
  PracticeScheduleResponse,
  PronunciationScoreResponse,
  RecommendationQuery,
  RecommendationResponse,
  RefreshTokenInput,
  ReviewQueueResponse,
  RevokeDevicesResponse,
  StickerAlbumResponse,
  SyllableScoreSchema,
  SystemAuditEventItem,
  TokenPairInput,
  TokenPairResponse,
  TotpEnabledResponse,
  TotpSetupResponse,
  TotpVerifyInput,
  UnitScoreSchema,
  UpdateChildProfileInput,
  UserResponse,
  VoiceSampleCreateInput,
  VoiceSampleExportManifestResponse,
  VoiceSampleListResponse,
  VoiceSampleResponse,
  AssignmentInput,
  AssignmentResponse,
  ReviewInput,
  ReviewResponse,
  ReviewDetailResponse,
  ProgressReportResponse,
  ReportQuery,
  AttemptInput,
  AttemptQuery,
  AttemptResponse,
  AuthResponse,
  ChildInput,
  ChildResponse,
  ConsentInput,
  ConsentResponse,
  CreateAttemptResponse,
  ErrorResponse,
  Evaluation,
  Exercise,
  HealthResponse,
  ProgressResponse,
  RegisterInput,
  SessionInput,
  SessionResponse,
  SpeechJob,
  SpeechResponse,
} from '@speakup/contracts';

const schemaList = {
  AdminBulkExerciseStatusInput,
  AdminBulkExerciseStatusResponse,
  AdminChildCreateInput,
  AdminChildDetail360Response,
  AdminChildListResponse: AdminChildSummary.array(),
  AdminChildPlanInput,
  AdminChildSummary,
  AdminChildUpdateInput,
  AdminExerciseInput,
  AdminExerciseResponse,
  AdminExerciseListResponse: AdminExerciseResponse.array(),
  AdminExerciseStatusInput,
  AdminOverviewResponse,
  AdminUserCreateInput,
  AdminUserSummary,
  AdminUserListResponse: AdminUserSummary.array(),
  AdminUserUpdateInput,
  AiContentDraftContractInput,
  AiContentDraftResponse,
  AiFilterSuggestContractInput,
  AiFilterSuggestResponse,
  AiHelpQueryContractInput,
  AiHelpQueryResponse,
  AiMascotLinesContractInput,
  AiMascotLinesResponse,
  AiWeeklySummaryContractInput,
  AiWeeklySummaryResponse,
  ChildAssentInput,
  ChildAssentResponse,
  CompleteDailyTurnInput,
  CompleteDailyTurnResponse,
  ContentReviewDecisionInput,
  ContentReviewQueueQuery,
  ContentReviewQueueResponse,
  ContentSampleBatchGradeInput,
  ContentSampleBatchItem,
  ContentSampleBatchListResponse,
  CreateChildInput,
  DailyPathResponse,
  DailyPathTurn,
  DailyPathUnit,
  DeleteAccountResponse,
  DeviceSessionItem,
  DeviceSessionListResponse: DeviceSessionItem.array(),
  EmailDeliveryLogPageResponse,
  EmailDeliveryLogQuery,
  EmailOtpToggleInput,
  EmailOtpToggleResponse,
  ExerciseCatalogPageResponse,
  ExerciseCatalogQuery,
  GameContentResponse,
  GameSessionCreateInput,
  GameSessionResponse,
  GameSummaryResponse,
  GameVoiceTurnResponse,
  GuardianDataExportResponse,
  InvitationAcceptInput,
  InvitationAcceptedResponse,
  InvitationCreateInput,
  InvitationCreatedResponse,
  LearnerProfile,
  OpsMetricsResponse,
  OtpAuthResultResponse,
  OtpCancelInput,
  OtpEmailChangeConfirmInput,
  OtpEmailChangeRequestInput,
  OtpIssuedResponse,
  OtpLoginInput,
  OtpLoginVerifyInput,
  OtpPasswordResetConfirmInput,
  OtpPasswordResetRequestInput,
  OtpRegisterInput,
  OtpResendInput,
  OtpVerifyInput,
  PasswordChangeInput,
  PasswordResetIssueInput,
  PasswordResetIssuedResponse,
  PasswordResetRedeemInput,
  PasswordResetRedeemedResponse,
  PracticePlanInput,
  PracticePlanResponse,
  PracticeScheduleInput,
  PracticeScheduleResponse,
  RecommendationQuery,
  RecommendationResponse,
  RefreshTokenInput,
  RevokeDevicesResponse,
  StickerAlbumResponse,
  SystemAuditEventItem,
  SystemAuditEventListResponse: SystemAuditEventItem.array(),
  TokenPairInput,
  TokenPairResponse,
  TotpEnabledResponse,
  TotpSetupResponse,
  TotpVerifyInput,
  UserResponse,
  AssignmentInput,
  AssignmentResponse,
  AssignmentListResponse: AssignmentResponse.array(),
  ReviewInput,
  ReviewResponse,
  ReviewDetailResponse,
  ProgressReportResponse,
  ReportQuery,
  RegisterInput,
  ChildInput,
  ConsentInput,
  SessionInput,
  AttemptInput,
  AttemptQuery,
  Exercise,
  SpeechJob,
  SpeechResponse,
  Evaluation,
  ErrorResponse,
  AuthResponse,
  ChildResponse,
  ChildListResponse: ChildResponse.array(),
  ExerciseListResponse: Exercise.array(),
  ConsentResponse,
  SessionResponse,
  CreateAttemptResponse,
  AttemptResponse,
  ProgressResponse,
  HealthResponse,
  PronunciationScoreResponse,
  ReviewQueueResponse,
  SyllableScoreSchema,
  UnitScoreSchema,
  UpdateChildProfileInput,
  VoiceSampleCreateInput,
  VoiceSampleExportManifestResponse,
  VoiceSampleListResponse,
  VoiceSampleResponse,
};
const schemas = Object.fromEntries(Object.entries(schemaList).map(([name, schema]) => [name, zodToJsonSchema(schema, { target: 'openApi3', $refStrategy: 'none' })]));
const operations = [
  { path: '/admin/exercises', method: 'get', input: null, output: 'AdminExerciseListResponse', status: 200 },
  { path: '/admin/exercises', method: 'post', input: 'AdminExerciseInput', output: 'AdminExerciseResponse', status: 201 },
  { path: '/admin/exercises/{id}', method: 'put', input: 'AdminExerciseInput', output: 'AdminExerciseResponse', status: 200 },
  { path: '/admin/exercises/{id}/status', method: 'put', input: 'AdminExerciseStatusInput', output: 'AdminExerciseResponse', status: 200 },
  { path: '/admin/exercises/bulk-status', method: 'post', input: 'AdminBulkExerciseStatusInput', output: 'AdminBulkExerciseStatusResponse', status: 201 },
  { path: '/admin/overview', method: 'get', input: null, output: 'AdminOverviewResponse', status: 200 },
  { path: '/admin/users', method: 'get', input: null, output: 'AdminUserListResponse', status: 200 },
  { path: '/admin/users', method: 'post', input: 'AdminUserCreateInput', output: 'AdminUserSummary', status: 201 },
  { path: '/admin/users/{id}', method: 'put', input: 'AdminUserUpdateInput', output: 'AdminUserSummary', status: 200 },
  { path: '/admin/children', method: 'get', input: null, output: 'AdminChildListResponse', status: 200 },
  { path: '/admin/children', method: 'post', input: 'AdminChildCreateInput', output: 'AdminChildSummary', status: 201 },
  { path: '/admin/children/{id}', method: 'get', input: null, output: 'AdminChildDetail360Response', status: 200 },
  { path: '/admin/children/{id}', method: 'put', input: 'AdminChildUpdateInput', output: 'AdminChildSummary', status: 200 },
  { path: '/admin/children/{id}', method: 'delete', input: null, output: 'ConsentResponse', status: 200 },
  { path: '/admin/children/{id}/plan', method: 'put', input: 'AdminChildPlanInput', output: 'PracticePlanResponse', status: 200 },
  { path: '/admin/children/{id}/attempts/{attemptId}/audio', method: 'get', input: null, output: 'binary', status: 200 },
  { path: '/admin/audit-events', method: 'get', input: null, output: 'SystemAuditEventListResponse', status: 200 },
  { path: '/admin/ops-metrics', method: 'get', input: null, output: 'OpsMetricsResponse', status: 200 },
  { path: '/admin/email-logs', method: 'get', input: null, output: 'EmailDeliveryLogPageResponse', status: 200 },
  { path: '/admin/content-review/queue', method: 'get', input: null, output: 'ContentReviewQueueResponse', status: 200 },
  { path: '/admin/content-review/items/{id}', method: 'put', input: 'ContentReviewDecisionInput', output: 'AdminExerciseResponse', status: 200 },
  { path: '/admin/content-review/sample-batches', method: 'get', input: null, output: 'ContentSampleBatchListResponse', status: 200 },
  { path: '/admin/content-review/sample-batches/{batchKey}', method: 'put', input: 'ContentSampleBatchGradeInput', output: 'ContentSampleBatchItem', status: 200 },
  { path: '/admin/voice-samples', method: 'get', input: null, output: 'VoiceSampleListResponse', status: 200 },
  { path: '/admin/voice-samples', method: 'post', input: 'VoiceSampleCreateInput', output: 'VoiceSampleResponse', status: 201 },
  { path: '/admin/voice-samples/{id}/audio', method: 'put', input: 'binary', output: 'VoiceSampleResponse', status: 200 },
  { path: '/admin/voice-samples/export', method: 'get', input: null, output: 'VoiceSampleExportManifestResponse', status: 200 },
  { path: '/attempts/{id}/audio', method: 'get', input: null, output: 'binary', status: 200 },
  { path: '/children/{id}/plan', method: 'get', input: null, output: 'PracticePlanResponse', status: 200 },
  { path: '/children/{id}/plan/revisions/{revision}', method: 'put', input: 'PracticePlanInput', output: 'PracticePlanResponse', status: 200 },
  { path: '/children/{id}/schedule', method: 'get', input: null, output: 'PracticeScheduleResponse', status: 200 },
  { path: '/children/{id}/schedule', method: 'put', input: 'PracticeScheduleInput', output: 'PracticeScheduleResponse', status: 200 },
  { path: '/children/{id}/assent', method: 'put', input: 'ChildAssentInput', output: 'ChildAssentResponse', status: 200 },
  { path: '/children/{id}/stickers', method: 'get', input: null, output: 'StickerAlbumResponse', status: 200 },
  { path: '/children/{id}/profile', method: 'put', input: 'UpdateChildProfileInput', output: 'ChildResponse', status: 200 },
  { path: '/children/{id}/daily-path', method: 'get', input: null, output: 'DailyPathResponse', status: 200 },
  { path: '/children/{id}/daily-turn', method: 'post', input: 'CompleteDailyTurnInput', output: 'CompleteDailyTurnResponse', status: 201 },
  { path: '/children/{id}/review-queue', method: 'get', input: null, output: 'ReviewQueueResponse', status: 200 },
  { path: '/children/{id}/pronunciation-score', method: 'post', input: 'binary', output: 'PronunciationScoreResponse', status: 201 },
  { path: '/children/{id}/pronunciation-quick', method: 'post', input: 'binary', output: 'PronunciationScoreResponse', status: 201 },
  { path: '/children/{id}/game-content', method: 'get', input: null, output: 'GameContentResponse', status: 200 },
  { path: '/children/{id}/game-voice-turn', method: 'post', input: 'binary', output: 'GameVoiceTurnResponse', status: 201 },
  { path: '/children/{id}/game-sessions', method: 'post', input: 'GameSessionCreateInput', output: 'GameSessionResponse', status: 201 },
  { path: '/children/{id}/game-summary', method: 'get', input: null, output: 'GameSummaryResponse', status: 200 },
  { path: '/children/{id}/export', method: 'get', input: null, output: 'GuardianDataExportResponse', status: 200 },
  { path: '/children/{id}/recommendations', method: 'get', input: null, output: 'RecommendationResponse', status: 200 },
  { path: '/me', method: 'get', input: null, output: 'UserResponse', status: 200 },
  { path: '/me', method: 'delete', input: null, output: 'DeleteAccountResponse', status: 200 },
  { path: '/children/{id}/assignments', method: 'get', input: null, output: 'AssignmentListResponse', status: 200 },
  { path: '/children/{id}/assignments/{specialistId}', method: 'put', input: 'AssignmentInput', output: 'AssignmentResponse', status: 200 },
  { path: '/attempts/{id}/reviews', method: 'get', input: null, output: 'ReviewDetailResponse', status: 200 },
  { path: '/attempts/{id}/reviews/{revision}', method: 'put', input: 'ReviewInput', output: 'ReviewResponse', status: 200 },
  { path: '/children/{id}/report', method: 'get', input: null, output: 'ProgressReportResponse', status: 200 },
  { path: '/health', method: 'get', input: null, output: 'HealthResponse', status: 200, public: true },
  { path: '/auth/register', method: 'post', input: 'RegisterInput', output: 'AuthResponse', status: 201, public: true },
  { path: '/auth/login', method: 'post', input: 'RegisterInput', output: 'AuthResponse', status: 201, public: true },
  { path: '/auth/token', method: 'post', input: 'TokenPairInput', output: 'TokenPairResponse', status: 201, public: true },
  { path: '/auth/refresh', method: 'post', input: 'RefreshTokenInput', output: 'TokenPairResponse', status: 201, public: true },
  { path: '/auth/devices', method: 'get', input: null, output: 'DeviceSessionListResponse', status: 200 },
  { path: '/auth/devices', method: 'delete', input: null, output: 'RevokeDevicesResponse', status: 200 },
  { path: '/auth/devices/{id}', method: 'delete', input: null, output: 'RevokeDevicesResponse', status: 200 },
  { path: '/auth/password', method: 'put', input: 'PasswordChangeInput', output: 'UserResponse', status: 200 },
  { path: '/auth/password/change', method: 'post', input: 'PasswordChangeInput', output: 'UserResponse', status: 201 },
  { path: '/auth/password-reset/issue', method: 'post', input: 'PasswordResetIssueInput', output: 'PasswordResetIssuedResponse', status: 201 },
  { path: '/auth/password-reset/redeem', method: 'post', input: 'PasswordResetRedeemInput', output: 'PasswordResetRedeemedResponse', status: 201, public: true },
  { path: '/auth/invitations', method: 'post', input: 'InvitationCreateInput', output: 'InvitationCreatedResponse', status: 201 },
  { path: '/auth/invitations/accept', method: 'post', input: 'InvitationAcceptInput', output: 'InvitationAcceptedResponse', status: 201 },
  { path: '/auth/totp/setup', method: 'post', input: null, output: 'TotpSetupResponse', status: 201 },
  { path: '/auth/totp/enable', method: 'post', input: 'TotpVerifyInput', output: 'TotpEnabledResponse', status: 201 },
  { path: '/auth/otp/register', method: 'post', input: 'OtpRegisterInput', output: 'OtpIssuedResponse', status: 201, public: true },
  { path: '/auth/otp/register/verify', method: 'post', input: 'OtpVerifyInput', output: 'OtpAuthResultResponse', status: 201, public: true },
  { path: '/auth/otp/login', method: 'post', input: 'OtpLoginInput', output: 'OtpAuthResultResponse', status: 201, public: true },
  { path: '/auth/otp/login/verify', method: 'post', input: 'OtpLoginVerifyInput', output: 'OtpAuthResultResponse', status: 201, public: true },
  { path: '/auth/otp/password-reset/request', method: 'post', input: 'OtpPasswordResetRequestInput', output: 'OtpIssuedResponse', status: 201, public: true },
  { path: '/auth/otp/password-reset/confirm', method: 'post', input: 'OtpPasswordResetConfirmInput', output: 'OtpIssuedResponse', status: 201, public: true },
  { path: '/auth/otp/email-change/request', method: 'post', input: 'OtpEmailChangeRequestInput', output: 'OtpIssuedResponse', status: 201 },
  { path: '/auth/otp/email-change/confirm', method: 'post', input: 'OtpEmailChangeConfirmInput', output: 'OtpIssuedResponse', status: 201 },
  { path: '/auth/otp/resend', method: 'post', input: 'OtpResendInput', output: 'OtpIssuedResponse', status: 201, public: true },
  { path: '/auth/otp/cancel', method: 'post', input: 'OtpCancelInput', output: 'OtpIssuedResponse', status: 201, public: true },
  { path: '/auth/otp/2fa', method: 'put', input: 'EmailOtpToggleInput', output: 'EmailOtpToggleResponse', status: 200 },
  { path: '/children', method: 'post', input: 'ChildInput', output: 'ChildResponse', status: 201 },
  { path: '/children', method: 'get', input: null, output: 'ChildListResponse', status: 200 },
  { path: '/children/{id}/consent', method: 'put', input: 'ConsentInput', output: 'ConsentResponse', status: 200 },
  { path: '/children/{id}', method: 'delete', input: null, output: 'ConsentResponse', status: 200 },
  { path: '/exercises', method: 'get', input: null, output: 'ExerciseListResponse', status: 200, optionalAuth: true },
  { path: '/sessions', method: 'post', input: 'SessionInput', output: 'SessionResponse', status: 201 },
  { path: '/sessions/{id}', method: 'get', input: null, output: 'SessionResponse', status: 200 },
  { path: '/sessions/{id}/completion', method: 'put', input: null, output: 'SessionResponse', status: 200 },
  { path: '/sessions/{id}/cancellation', method: 'put', input: null, output: 'SessionResponse', status: 200 },
  { path: '/attempts', method: 'post', input: 'AttemptInput', output: 'CreateAttemptResponse', status: 201 },
  { path: '/attempts/{id}', method: 'get', input: null, output: 'AttemptResponse', status: 200 },
  { path: '/attempts/{id}/audio', method: 'put', input: 'binary', output: 'AttemptResponse', status: 200 },
  { path: '/children/{id}/progress', method: 'get', input: null, output: 'ProgressResponse', status: 200 },
  { path: '/ai/content-draft', method: 'post', input: 'AiContentDraftContractInput', output: 'AiContentDraftResponse', status: 201 },
  { path: '/ai/weekly-summary', method: 'post', input: 'AiWeeklySummaryContractInput', output: 'AiWeeklySummaryResponse', status: 201 },
  { path: '/ai/help', method: 'post', input: 'AiHelpQueryContractInput', output: 'AiHelpQueryResponse', status: 201 },
  { path: '/ai/filter-suggest', method: 'post', input: 'AiFilterSuggestContractInput', output: 'AiFilterSuggestResponse', status: 201 },
  { path: '/ai/mascot-lines', method: 'post', input: 'AiMascotLinesContractInput', output: 'AiMascotLinesResponse', status: 201 },
] as const;
const content = (name: string) => ({ 'application/json': { schema: { $ref: '#/components/schemas/' + name } } });
const correlationHeader = { 'X-Correlation-ID': { description: 'Server-generated or validated UUID', schema: { type: 'string', format: 'uuid' } } };
const paths: Record<string, Record<string, unknown>> = {};
for (const operation of operations) {
  const { path, method, input, output, status } = operation;
  const parameters: unknown[] = [{ in: 'header', name: 'X-Correlation-ID', required: false, schema: { type: 'string', format: 'uuid' } }];
  if (path.includes('{id}')) parameters.push({ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } });
  if (path.includes('{attemptId}')) parameters.push({ in: 'path', name: 'attemptId', required: true, schema: { type: 'string', format: 'uuid' } });
  if (path.includes('{batchKey}')) parameters.push({ in: 'path', name: 'batchKey', required: true, schema: { type: 'string', minLength: 1, maxLength: 80 } });
  if (path.includes('{specialistId}')) parameters.push({ in: 'path', name: 'specialistId', required: true, schema: { type: 'string', format: 'uuid' } });
  if (path.includes('{revision}')) parameters.push({ in: 'path', name: 'revision', required: true, schema: { type: 'integer', minimum: 1, maximum: 100 } });
  if (path.endsWith('/report')) for (const name of ['from', 'to', 'timeZone']) parameters.push({ in: 'query', name, required: false, schema: { type: 'string' }, description: 'Paired YYYY-MM-DD [from,to), max31 days; valid IANA timezone. Default14 local days.' });
  if (path === '/attempts' && method === 'post') parameters.push({ in: 'header', name: 'Idempotency-Key', required: true, schema: { type: 'string', format: 'uuid' } });
  if (path.endsWith('/recommendations')) parameters.push({ in: 'query', name: 'interactionMode', required: false, schema: { type: 'string', enum: ['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK'] } });
  if (path === '/children/{id}/daily-path' && method === 'get') {
    parameters.push({ in: 'query', name: 'unitId', required: false, schema: { type: 'string', minLength: 1, maxLength: 80 } });
  }
  if (path === '/children/{id}/game-content' && method === 'get') {
    parameters.push({ in: 'query', name: 'game', required: false, schema: { type: 'string', enum: ['G1', 'G2', 'G3'] } });
    parameters.push({ in: 'query', name: 'pair', required: false, schema: { type: 'string', enum: ['ALL', 'l/n', 'tr/ch', 's/x', 'r/d/gi', 'ng/ngh', 'c/k/q', 'hỏi/ngã', 'n/ng', 't/c', 'm/p', 'final_coda', 'tone'] } });
    parameters.push({ in: 'query', name: 'lnTier', required: false, schema: { type: 'string', enum: ['L0_DISCRIMINATION', 'L1_WORD', 'L2_MINIMAL_PAIR', 'L3_PHRASE'] } });
    parameters.push({ in: 'query', name: 'stage', required: false, schema: { type: 'string', enum: ['STAGE_1_ARTICULATION', 'STAGE_2_SYLLABLE_TONE', 'STAGE_3_WORD_POSITION', 'STAGE_4_PHRASE_CARRIER', 'STAGE_5_DIALOGUE_STORY'] } });
    parameters.push({ in: 'query', name: 'exerciseIds', required: false, schema: { type: 'string', maxLength: 600 } });
  }
  if (path === '/children/{id}/game-voice-turn' && method === 'post') {
    parameters.push({ in: 'query', name: 'exerciseId', required: false, schema: { type: 'string', format: 'uuid' } });
    parameters.push({ in: 'query', name: 'targetText', required: false, schema: { type: 'string', maxLength: 160 } });
    parameters.push({ in: 'query', name: 'foilText', required: false, schema: { type: 'string', maxLength: 160 } });
    parameters.push({ in: 'query', name: 'game', required: false, schema: { type: 'string', enum: ['G1', 'G2', 'G3'] } });
    parameters.push({ in: 'query', name: 'partial', required: false, schema: { type: 'string', enum: ['0', '1', 'true', 'false'] } });
  }
  if (path === '/admin/children' && method === 'get') {
    parameters.push({ in: 'query', name: 'search', required: false, schema: { type: 'string', maxLength: 80 } });
    parameters.push({ in: 'query', name: 'ageBand', required: false, schema: { type: 'string', enum: ['4-6', '7-8'] } });
    parameters.push({ in: 'query', name: 'stage', required: false, schema: { type: 'string', maxLength: 40 } });
    parameters.push({ in: 'query', name: 'guardianId', required: false, schema: { type: 'string', format: 'uuid' } });
  }
  if (path === '/children/{id}/game-summary' && method === 'get') parameters.push({ in: 'query', name: 'days', required: false, schema: { type: 'integer', minimum: 1, maximum: 31 } });
  if (path === '/children/{id}/pronunciation-score' && method === 'post') {
    parameters.push({ in: 'query', name: 'targetText', required: false, schema: { type: 'string', maxLength: 160 } });
    parameters.push({ in: 'query', name: 'exerciseId', required: false, schema: { type: 'string', format: 'uuid' } });
  }
  if (path === '/children/{id}/pronunciation-quick' && method === 'post') {
    parameters.push({ in: 'query', name: 'candidates', required: false, schema: { type: 'string', maxLength: 2048 } });
    parameters.push({ in: 'query', name: 'targetText', required: false, schema: { type: 'string', maxLength: 160 } });
  }
  if (path === '/exercises' && method === 'get') {
    for (const name of ['cursor', 'limit', 'topic', 'ageBand', 'interactionMode', 'contentUnit', 'approvalTier', 'tone', 'initial', 'stage', 'pair', 'search', 'paginated', 'sort']) {
      parameters.push({ in: 'query', name, required: false, schema: { type: 'string' } });
    }
  }
  if (path === '/admin/email-logs' && method === 'get') {
    for (const name of ['status', 'purpose', 'from', 'to', 'cursor', 'limit']) {
      parameters.push({ in: 'query', name, required: false, schema: { type: 'string' } });
    }
  }
  if (path === '/admin/content-review/queue' && method === 'get') {
    for (const name of ['status', 'approvalTier', 'topic', 'interactionMode', 'pack', 'sampleBatchKey', 'search', 'cursor', 'limit']) {
      parameters.push({ in: 'query', name, required: false, schema: { type: 'string' } });
    }
  }
  if ((path === '/attempts/{id}' && method === 'get') || (path === '/attempts/{id}/audio' && method === 'put') || (path === '/children/{id}/progress' && method === 'get')) {
    parameters.push({ in: 'query', name: 'view', required: false, schema: { type: 'string', enum: ['child', 'adult'] }, description: 'Redacts transcript/confidence/evaluation on child-facing surface when view=child.' });
  }
  const binaryContent = Object.fromEntries(['audio/webm', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg'].map(type => [type, { schema: { type: 'string', format: 'binary', maxLength: 4 * 1024 * 1024 } }]));
  const wavOnlyBinaryContent = Object.fromEntries(['audio/wav', 'audio/x-wav'].map(type => [type, { schema: { type: 'string', format: 'binary', maxLength: 4 * 1024 * 1024 } }]));
  const error = { description: 'Safe error envelope; code mapping in integration.md', headers: correlationHeader, content: content('ErrorResponse') };
  const errors = Object.fromEntries([400, 401, 403, 404, 409, 410, 413, 415, 422, 423, 429, 500, 503].map(code => [String(code), error]));
  const responseContent = path === '/exercises' && method === 'get'
    ? { 'application/json': { schema: { oneOf: [{ $ref: '#/components/schemas/ExerciseListResponse' }, { $ref: '#/components/schemas/ExerciseCatalogPageResponse' }] } } }
    : output === 'binary'
      ? binaryContent
      : content(output);
  const extraResponses = path === '/children/{id}/game-sessions' && method === 'post'
    ? { '200': { description: 'Idempotently replayed game session by clientSessionKey', headers: correlationHeader, content: content('GameSessionResponse') } }
    : {};
  const security = 'public' in operation && operation.public
    ? []
    : 'optionalAuth' in operation && operation.optionalAuth
      ? [{}, { bearerAuth: [] }]
      : [{ bearerAuth: [] }];
  const requestBodyContent =
    input === 'binary'
      ? path === '/admin/voice-samples/{id}/audio'
        ? wavOnlyBinaryContent
        : binaryContent
      : input
        ? content(input)
        : null;
  paths[path] ??= {};
  paths[path][method] = { security, parameters, ...(requestBodyContent ? { requestBody: { required: true, content: requestBodyContent } } : {}), responses: { [String(status)]: { description: status === 201 ? 'Created or idempotently replayed resource' : 'Read or mutation result', headers: correlationHeader, content: responseContent }, ...extraResponses, ...errors, default: error } };
}
await mkdir('docs/contracts/generated', { recursive: true });
await writeFile('docs/contracts/generated/openapi.json', JSON.stringify({ openapi: '3.0.3', info: { title: 'SpeakUp Kids local', version: '1.0.0', description: 'Implemented local HTTP routes, including assignment, immutable review with protected audio streaming proxy, progress reports with scheduled adherence, and local ADMIN exercise approval workflow. No public role-provisioning routes.' }, servers: [{ url: 'http://localhost:4000/v1' }], paths, components: { schemas, securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } } }, null, 2));
for (const [name, schema] of Object.entries(schemaList)) await writeFile('docs/contracts/generated/' + name + '.schema.json', JSON.stringify(zodToJsonSchema(schema, { $refStrategy: 'none' }), null, 2));
console.log('Generated current request/response contracts from canonical Zod schemas');
