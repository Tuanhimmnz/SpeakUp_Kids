/**
 * Single source of truth for every public-facing number on guest pages (/, /about, /voice-lab).
 * Never hardcode content counts elsewhere — examiners cross-check numbers across pages.
 * Live, exact counts are shown only on the admin console (read from the database).
 */
export const PUBLIC_CONTENT_STATS = {
  /** Exact seeded APPROVED catalog across 5 stages, 10 contrast groups & 320 dual-dialect items. */
  approvedExercisesLabel: '2.606',
  approvedExercisesExact: 2606,
  approvedExercisesFloor: 2600,
  modelAudioFilesExact: 3223,
  curriculumStages: 5,
  phonologicalPairGroups: 10,
  lnTrueMinimalPairs: 350,
  voiceGames: 5,
  /** Three audiences: child, parent/speech specialist, administrator. */
  audienceGroups: 3,
  audienceGroupsLabel: 'bé · phụ huynh và chuyên viên · quản trị',
} as const;

export const PUBLIC_PRIVACY_SUMMARY: readonly string[] = [
  'Giọng bé chỉ được xử lý trong bộ nhớ máy chủ của dự án để nhận dạng, không lưu tệp âm thanh trong trò chơi.',
  'Bản thu luyện tập (nếu bố mẹ bật) chỉ bố mẹ và chuyên viên được giao nghe lại, và có thể xoá bất cứ lúc nào.',
  'Phần gợi ý mẹo tập tại nhà chỉ nhận từ vựng mục tiêu dạng chữ, không bao giờ nhận giọng nói của bé.',
] as const;
