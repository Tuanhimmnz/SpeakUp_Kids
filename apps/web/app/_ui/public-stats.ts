/**
 * Single source of truth for every public-facing number on guest pages (/, /about, /voice-lab).
 * Never hardcode content counts elsewhere — examiners cross-check numbers across pages.
 * Live, exact counts are shown only on the admin console (read from the database).
 */
export const PUBLIC_CONTENT_STATS = {
  /** Exact seeded APPROVED catalog (582 base 5-stage items + 28 L/N minimal-pair items in V35 = 610). */
  approvedExercisesLabel: '610',
  approvedExercisesExact: 610,
  approvedExercisesFloor: 600,
  modelAudioFilesExact: 565,
  curriculumStages: 5,
  phonologicalPairGroups: 7,
  lnTrueMinimalPairs: 12,
  voiceGames: 3,
  /** Three audiences: child, parent/speech specialist, administrator. */
  audienceGroups: 3,
  audienceGroupsLabel: 'bé · phụ huynh và chuyên viên · quản trị',
} as const;

export const PUBLIC_PRIVACY_SUMMARY: readonly string[] = [
  'Giọng bé chỉ được xử lý trong bộ nhớ máy chủ của dự án để nhận dạng, không lưu tệp âm thanh trong trò chơi.',
  'Bản thu luyện tập (nếu bố mẹ bật) chỉ bố mẹ và chuyên viên được giao nghe lại, và có thể xoá bất cứ lúc nào.',
  'Trợ lý gợi ý dùng Gemini chỉ nhận từ vựng mục tiêu dạng chữ, không bao giờ nhận giọng nói của bé.',
] as const;
