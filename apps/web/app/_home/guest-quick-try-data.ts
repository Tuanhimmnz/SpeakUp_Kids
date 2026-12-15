import type { ExerciseSnapshot } from '@speakup/contracts';
import { resolveMediaHref } from '../_ui/media-url';
import type { GuestQuickTryGroupId } from './home-types';

export const GUEST_QUICK_TRY_GROUPS: ReadonlyArray<{
  slug: GuestQuickTryGroupId;
  label: string;
  shortBadge: string;
  pairGroup: string;
  pairKeys: readonly string[];
}> = [
  { slug: 'ln', label: 'Cặp L / N', shortBadge: 'Cặp L/N', pairGroup: 'l/n', pairKeys: ['l/n'] },
  { slug: 'sx', label: 'Cặp S / X', shortBadge: 'Cặp S/X', pairGroup: 's/x', pairKeys: ['s/x'] },
  { slug: 'trch', label: 'Cặp TR / CH', shortBadge: 'Cặp TR/CH', pairGroup: 'tr/ch', pairKeys: ['tr/ch'] },
  { slug: 'hoinga', label: 'Hỏi / Ngã', shortBadge: 'Hỏi/Ngã', pairGroup: 'hỏi/ngã', pairKeys: ['hỏi/ngã'] },
  { slug: 'nng', label: 'Âm cuối -N/-NG', shortBadge: 'Âm cuối -N/-NG', pairGroup: 'n/ng', pairKeys: ['n/ng'] },
];

export const GUEST_QUICK_TRY_CARDS_BY_GROUP: Readonly<
  Record<GuestQuickTryGroupId, readonly ExerciseSnapshot[]>
> = {
  ln: [
    {
      id: '00000000-0000-4000-8000-000000003501', title: 'No', targetText: 'no', acceptedAnswers: ['no'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/ln-v1/ln-mp-n-no-lo.wav', promptImage: '/illustrations/ln-v1/ln-bung-no.svg',
      phonologicalPair: 'l/n', minimalPairText: 'lo', topic: 'gia đình',
    },
    {
      id: '00000000-0000-4000-8000-000000003502', title: 'Lo', targetText: 'lo', acceptedAnswers: ['lo'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/ln-v1/ln-mp-l-no-lo.wav', promptImage: '/illustrations/ln-v1/ln-khuon-lo.svg',
      phonologicalPair: 'l/n', minimalPairText: 'no', topic: 'gia đình',
    },
    {
      id: '00000000-0000-4000-8000-000000003503', title: 'Na', targetText: 'na', acceptedAnswers: ['na'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/ln-v1/ln-mp-n-na-la.wav', promptImage: '/illustrations/items/qua-na.svg',
      phonologicalPair: 'l/n', minimalPairText: 'la', topic: 'trái cây',
    },
    {
      id: '00000000-0000-4000-8000-000000003504', title: 'La', targetText: 'la', acceptedAnswers: ['la'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/ln-v1/ln-mp-l-na-la.wav', promptImage: '/illustrations/ln-v1/ln-not-la.svg',
      phonologicalPair: 'l/n', minimalPairText: 'na', topic: 'đồ chơi',
    },
  ],
  sx: [
    {
      id: '00000000-0000-4000-8000-000000003511', title: 'Nước sôi', targetText: 'nước sôi', acceptedAnswers: ['nước sôi'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-sx-nuoc-soi.wav', promptImage: '/illustrations/items/cai-am.svg',
      phonologicalPair: 's/x', minimalPairText: 'đĩa xôi', topic: 'đồ bếp',
    },
    {
      id: '00000000-0000-4000-8000-000000003512', title: 'Ngôi sao', targetText: 'ngôi sao', acceptedAnswers: ['ngôi sao'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-sx-ngoi-sao.wav', promptImage: '/illustrations/items/ngoi-sao.svg',
      phonologicalPair: 's/x', minimalPairText: 'xôn xao', topic: 'thiên nhiên',
    },
    {
      id: '00000000-0000-4000-8000-000000003513', title: 'Giọt sương', targetText: 'giọt sương', acceptedAnswers: ['giọt sương'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-sx-giot-suong.wav', promptImage: '/illustrations/items/suong-mai.svg',
      phonologicalPair: 's/x', minimalPairText: 'khung xương', topic: 'thời tiết',
    },
    {
      id: '00000000-0000-4000-8000-000000003514', title: 'Dòng sông', targetText: 'dòng sông', acceptedAnswers: ['dòng sông'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-sx-dong-song.wav', promptImage: '/illustrations/items/dong-song.svg',
      phonologicalPair: 's/x', minimalPairText: 'xông hơi', topic: 'thiên nhiên',
    },
  ],
  trch: [
    {
      id: '00000000-0000-4000-8000-000000003521', title: 'Cây tre', targetText: 'cây tre', acceptedAnswers: ['cây tre'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-trch-cay-tre.wav', promptImage: '/illustrations/v37-diverse/v37-trch-bamboo-bird.svg',
      phonologicalPair: 'tr/ch', minimalPairText: 'ô che', topic: 'thiên nhiên',
    },
    {
      id: '00000000-0000-4000-8000-000000003522', title: 'Con trâu', targetText: 'con trâu', acceptedAnswers: ['con trâu'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-trch-con-trau.wav', promptImage: '/illustrations/v37-diverse/v37-trch-buffalo-field.svg',
      phonologicalPair: 'tr/ch', minimalPairText: 'viên châu', topic: 'con vật',
    },
    {
      id: '00000000-0000-4000-8000-000000003523', title: 'Bức tranh', targetText: 'bức tranh', acceptedAnswers: ['bức tranh'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-trch-buc-tranh.wav', promptImage: '/illustrations/items/giay-ve.svg',
      phonologicalPair: 'tr/ch', minimalPairText: 'quả chanh', topic: 'trường học',
    },
    {
      id: '00000000-0000-4000-8000-000000003524', title: 'Trẻ', targetText: 'trẻ', acceptedAnswers: ['trẻ'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-trch-tre-che.wav', promptImage: '/illustrations/items/em-be.svg',
      phonologicalPair: 'tr/ch', minimalPairText: 'chẻ', topic: 'gia đình',
    },
  ],
  hoinga: [
    {
      id: '00000000-0000-4000-8000-000000003531', title: 'Mở cửa', targetText: 'mở cửa', acceptedAnswers: ['mở cửa'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-hn-mo-cua.wav', promptImage: '/illustrations/v37-diverse/v37-hoinga-open-window.svg',
      phonologicalPair: 'hỏi/ngã', minimalPairText: 'dầu mỡ', topic: 'nhà cửa',
    },
    {
      id: '00000000-0000-4000-8000-000000003532', title: 'Cái cổ', targetText: 'cái cổ', acceptedAnswers: ['cái cổ'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-hn-cai-co.wav', promptImage: '/illustrations/items/khan-quang.svg',
      phonologicalPair: 'hỏi/ngã', minimalPairText: 'mâm cỗ', topic: 'cơ thể',
    },
    {
      id: '00000000-0000-4000-8000-000000003533', title: 'Quyển vở', targetText: 'quyển vở', acceptedAnswers: ['quyển vở'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v37-diverse/v37-mp-hn-quyen-vo.wav', promptImage: '/illustrations/items/quyen-vo.svg',
      phonologicalPair: 'hỏi/ngã', minimalPairText: 'đổ vỡ', topic: 'đồ dùng học tập',
    },
    {
      id: '00000000-0000-4000-8000-000000003534', title: 'Vẻ đẹp', targetText: 'vẻ đẹp', acceptedAnswers: ['vẻ đẹp'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v40-mega/v40-mp-164-ve-dep.wav', promptImage: '/illustrations/items/nu-cuoi.svg',
      phonologicalPair: 'hỏi/ngã', minimalPairText: 'vẽ tranh', topic: 'cảm xúc',
    },
  ],
  nng: [
    {
      id: '00000000-0000-4000-8000-000000003541', title: 'Bản làng', targetText: 'bản làng', acceptedAnswers: ['bản làng'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v40-mega/v40-mp-004-ban-lang.wav', promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
      phonologicalPair: 'n/ng', minimalPairText: 'bảng phấn', topic: 'thiên nhiên',
    },
    {
      id: '00000000-0000-4000-8000-000000003542', title: 'Giò lan', targetText: 'giò lan', acceptedAnswers: ['giò lan'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v40-mega/v40-mp-003-gio-lan.wav', promptImage: '/illustrations/v40-mega/v40-butterfly-orchid-garden.svg',
      phonologicalPair: 'n/ng', minimalPairText: 'khoai lang', topic: 'thiên nhiên',
    },
    {
      id: '00000000-0000-4000-8000-000000003543', title: 'Bùn non', targetText: 'bùn non', acceptedAnswers: ['bùn non'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v40-mega/v40-mp-015-bun-non.wav', promptImage: '/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg',
      phonologicalPair: 'n/ng', minimalPairText: 'bùng sáng', topic: 'thiên nhiên',
    },
    {
      id: '00000000-0000-4000-8000-000000003544', title: 'Đèn bàn', targetText: 'đèn bàn', acceptedAnswers: ['đèn bàn'],
      contentUnit: 'WORD', interactionMode: 'LISTEN_REPEAT', version: 1, maxAttempts: 3,
      modelAudio: '/audio/v40-mega/v40-mp-021-den-ban.wav', promptImage: '/illustrations/items/den-ban.svg',
      phonologicalPair: 'n/ng', minimalPairText: 'cây bàng', topic: 'nhà cửa',
    },
  ],
};

export function collectGuestQuickTryPreloadAudioUrls(
  apiUrl: string,
  groupSlug: GuestQuickTryGroupId,
  playableDeck?: readonly ExerciseSnapshot[],
): string[] {
  const seen = new Set<string>();
  const push = (rawPath: string | null | undefined) => {
    const resolved = resolveMediaHref(apiUrl, rawPath);
    if (resolved && seen.size < 8) seen.add(resolved);
  };
  const primaryCards =
    playableDeck && playableDeck.length > 0
      ? playableDeck
      : (GUEST_QUICK_TRY_CARDS_BY_GROUP[groupSlug] ?? []);
  for (const card of primaryCards) {
    if (card.interactionMode === 'PICTURE_NAMING') continue;
    push(card.modelAudio);
    push(card.southernModelAudio);
  }
  for (const fallback of GUEST_QUICK_TRY_CARDS_BY_GROUP[groupSlug] ?? []) {
    push(fallback.modelAudio);
  }
  return Array.from(seen);
}
