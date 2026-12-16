'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ANONYMIZED_SPEAKER_ID_RE,
  UserResponse,
  VoiceSampleListResponse,
  isValidAnonymizedSpeakerId,
  type VoiceSampleExportManifestResponseType,
  type VoiceSampleListResponseType,
} from '@speakup/contracts';
import { configureCrossOriginSampleAudio } from '../../_ui/kinetic-primitives';
import { resolveMediaHref } from '../../_ui/media-url';
import type { SessionUser } from '../../_ui/session-store';
import { resumeSharedMediaAudioContext } from '../../_ui/voice-visualizer';
import type { StudioWordPairItem } from './word-pairs-catalog';

export function isVoiceSampleStudioAuthorizedRole(role?: string | null): boolean {
  return role === 'ADMIN' || role === 'CONTENT_EDITOR';
}

export type StudioSampleFetchOutcome =
  | { kind: 'skipped' }
  | { kind: 'forbidden_role'; user: SessionUser | null }
  | { kind: 'unauthorized'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; user: SessionUser | null; sampleList: VoiceSampleListResponseType };

export async function loadAuthorizedStudioSamplesFromApi(params: {
  apiBaseUrl: string;
  authToken: string;
  knownRole?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<StudioSampleFetchOutcome> {
  const { apiBaseUrl, authToken, knownRole, fetchImpl = fetch } = params;
  if (!authToken) return { kind: 'skipped' };
  if (knownRole && !isVoiceSampleStudioAuthorizedRole(knownRole)) {
    return { kind: 'forbidden_role', user: null };
  }
  try {
    const headers = { Authorization: `Bearer ${authToken}` };
    let verifiedUser: SessionUser | null = null;
    let effectiveRole = knownRole ?? null;

    const meRes = await fetchImpl(`${apiBaseUrl}/me`, { headers, cache: 'no-store' });
    if (meRes.status === 401) {
      return { kind: 'unauthorized', message: 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.' };
    }
    if (meRes.ok) {
      const parsedMe = UserResponse.safeParse(await meRes.json().catch(() => null));
      if (parsedMe.success) {
        verifiedUser = parsedMe.data;
        effectiveRole = parsedMe.data.role;
      }
    } else if (!effectiveRole) {
      return { kind: 'error', message: 'Chưa xác minh được quyền truy cập từ máy chủ. Vui lòng thử lại.' };
    }

    if (!isVoiceSampleStudioAuthorizedRole(effectiveRole)) {
      return { kind: 'forbidden_role', user: verifiedUser };
    }

    const listRes = await fetchImpl(`${apiBaseUrl}/admin/voice-samples`, { headers, cache: 'no-store' });
    if (listRes.status === 401) {
      return { kind: 'unauthorized', message: 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.' };
    }
    if (listRes.status === 403) {
      return { kind: 'error', message: 'Tài khoản hiện tại chưa có quyền truy cập kho mẫu thu âm.' };
    }
    if (!listRes.ok) {
      return { kind: 'error', message: 'Chưa tải được danh sách mẫu thu từ máy chủ. Vui lòng thử lại.' };
    }
    const parsed = VoiceSampleListResponse.safeParse(await listRes.json().catch(() => null));
    if (!parsed.success) {
      return { kind: 'error', message: 'Dữ liệu danh sách mẫu thu trả về chưa đúng định dạng.' };
    }
    return { kind: 'ok', user: verifiedUser, sampleList: parsed.data };
  } catch {
    return {
      kind: 'error',
      message: 'Không kết nối được máy chủ phòng thu mẫu. Vui lòng kiểm tra mạng và thử lại.',
    };
  }
}

export interface StudioPairReferenceAudio {
  readonly audioPath: string;
  readonly spokenText: string;
  readonly isCarrierCompound: boolean;
}

export function validateStudioSpeakerSlug(raw: string): { valid: boolean; reason: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, reason: 'Vui lòng nhập mã ẩn danh (ví dụ: nguoidoc_01).' };
  if (trimmed.includes('@') || /(?:gmail|yahoo|hotmail|outlook|icloud)/i.test(trimmed)) {
    return { valid: false, reason: 'Không dùng địa chỉ email làm mã người đọc.' };
  }
  if (/(?:0|84)(?:[-_]?\d){8,10}/.test(trimmed) || /\d{8,}/.test(trimmed)) {
    return { valid: false, reason: 'Không dùng số điện thoại làm mã người đọc.' };
  }
  if (!ANONYMIZED_SPEAKER_ID_RE.test(trimmed) || !isValidAnonymizedSpeakerId(trimmed)) {
    return {
      valid: false,
      reason: 'Mã cần dài 3-32 ký tự chữ thường a-z, số 0-9, gạch dưới hoặc gạch ngang.',
    };
  }
  return { valid: true, reason: 'Mã ẩn danh hợp lệ, không chứa thông tin định danh.' };
}

export function downloadStudioExportManifestJson(
  manifest: VoiceSampleExportManifestResponseType,
): void {
  if (typeof document === 'undefined') return;
  const jsonBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
  const dlUrl = URL.createObjectURL(jsonBlob);
  const anchor = document.createElement('a');
  anchor.href = dlUrl;
  anchor.download = `speakup-voice-samples-60-20-20-${manifest.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(dlUrl);
}

export async function exportStudioManifestFromApi(
  apiBaseUrl: string,
  authToken: string,
): Promise<VoiceSampleExportManifestResponseType> {
  const { VoiceSampleExportManifestResponse } = await import('@speakup/contracts');
  const res = await fetch(`${apiBaseUrl}/admin/voice-samples/export`, {
    headers: { Authorization: `Bearer ${authToken}` },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('Chưa xuất được tệp JSON phân tập 60/20/20.');
  const manifest = VoiceSampleExportManifestResponse.parse(await res.json());
  downloadStudioExportManifestJson(manifest);
  return manifest;
}

const STUDIO_PAIR_REFERENCE_MAP: Readonly<
  Record<string, readonly [audioPath: string, spokenText: string, isCarrierCompound: boolean]>
> = {
  'wp-001': ['/audio/ln-v1/ln-core-non.wav', 'nón', false],
  'wp-002': ['/audio/ln-v1/ln-core-la.wav', 'lá', false],
  'wp-003': ['/audio/ln-v1/ln-mp-n-noi-loi.wav', 'nồi', false],
  'wp-004': ['/audio/curriculum-v30/v30-s1-l-n-lua-moi.wav', 'lúa mới', true],
  'wp-005': ['/audio/ln-v1/ln-mp-n-nam-lam.wav', 'năm', false],
  'wp-006': ['/audio/ln-v1/ln-mp-n-na-la.wav', 'na', false],
  'wp-007': ['/audio/ln-v1/ln-mp-n-no-lo.wav', 'no', false],
  'wp-008': ['/audio/ln-v1/ln-mp-n-nua-lua.wav', 'nửa', false],
  'wp-009': ['/audio/ln-v1/ln-mp-l-nua-lua.wav', 'lửa', false],
  'wp-010': ['/audio/ln-v1/ln-mp-n-nang-lang-huyen.wav', 'nàng', false],
  'wp-011': ['/audio/ln-v1/ln-mp-l-nang-lang-huyen.wav', 'làng', false],
  'wp-012': ['/audio/ln-v1/ln-mp-n-nen-len.wav', 'nên', false],
  'wp-013': ['/audio/ln-v1/ln-mp-l-nen-len.wav', 'lên', false],
  'wp-014': ['/audio/ln-v1/ln-mp-n-nong-long.wav', 'nông', false],
  'wp-015': ['/audio/ln-v1/ln-mp-l-nong-long.wav', 'lông', false],
  'wp-016': ['/audio/ln-v1/ln-mp-n-nac-lac.wav', 'nạc', false],
  'wp-017': ['/audio/ln-v1/ln-mp-l-nac-lac.wav', 'lạc', false],
  'wp-018': ['/audio/curriculum-v30/v30-s1-l-n-nai-con.wav', 'nai con', true],
  'wp-019': ['/audio/v40-mega/v40-dual-017-lan-tim.wav', 'lan tím', true],
  'wp-020': ['/audio/v39-expanded/v39-mp-073-mau-nau.wav', 'màu nâu', true],
  'wp-021': ['/audio/curated-vi/nui.wav', 'núi', false],
  'wp-022': ['/audio/v39-expanded/v39-mp-030-lat-cam.wav', 'lát cam', true],
  'wp-023': ['/audio/v39-expanded/v39-mp-076-nam-gao.wav', 'nắm gạo', true],
  'wp-024': ['/audio/ln-v1/ln-mp-n-nang-lang-nang.wav', 'nặng', false],
  'wp-025': ['/audio/ln-v1/ln-mp-l-nang-lang-nang.wav', 'lặng', false],
  'wp-026': ['/audio/curriculum-v30/v30-s2-l-n-nam-rom.wav', 'nấm rơm', true],
  'wp-027': ['/audio/curriculum-v30/v30-s2-l-n-nang-am.wav', 'nắng ấm', true],
  'wp-028': ['/audio/v40-mega/v40-mp-075-troi-lang.wav', 'trời lắng', true],
  'wp-029': ['/audio/curriculum-v30/v30-s2-l-n-non-la.wav', 'nón lá', false],
  'wp-031': ['/audio/curriculum-v30/v30-s3-s-x-soi-suc.wav', 'sôi sục', true],
  'wp-032': ['/audio/curriculum-v30/v30-s1-s-x-xoi-gac.wav', 'xôi gấc', true],
  'wp-033': ['/audio/v39-expanded/v39-mp-093-qua-sau.wav', 'quả sấu', true],
  'wp-034': ['/audio/v39-expanded/v39-mp-099-so-sau-foil.wav', 'xấu hổ', true],
  'wp-035': ['/audio/v40-mega/v40-mp-111-sa-mac.wav', 'sa mạc', true],
  'wp-036': ['/audio/curriculum-v30/v30-s3-s-x-xa-xoi.wav', 'xa xôi', true],
  'wp-037': ['/audio/curated-vi/sach.wav', 'sách', false],
  'wp-038': ['/audio/curriculum-v30/v30-s2-s-x-sao-bien.wav', 'sao biển', true],
  'wp-039': ['/audio/curriculum-v30/v30-s1-s-x-song-sau.wav', 'sông sâu', true],
  'wp-040': ['/audio/curriculum-v30/v30-s1-s-x-sen-hong.wav', 'sen hồng', true],
  'wp-041': ['/audio/curriculum-v30/v30-s1-tr-ch-tre-xanh.wav', 'tre xanh', true],
  'wp-042': ['/audio/curriculum-v30/v30-s1-tr-ch-che-nang.wav', 'che nắng', true],
  'wp-043': ['/audio/curriculum-v30/v30-s2-hoi-nga-ve-tranh.wav', 'vẽ tranh', true],
  'wp-044': ['/audio/v40-mega/v40-cur-347-qua-chanh.wav', 'quả chanh', true],
  'wp-045': ['/audio/curated-vi/trau.wav', 'trâu', false],
  'wp-046': ['/audio/v37-diverse/v37-mp-trch-tre-che.wav', 'trẻ', false],
  'wp-047': ['/audio/curriculum-v30/v30-s1-tr-ch-trang-sang.wav', 'trăng sáng', true],
  'wp-048': ['/audio/curriculum-v30/v30-s2-tr-ch-trong-truong.wav', 'trống trường', true],
  'wp-049': ['/audio/v40-mega/v40-mp-092-trai-chieu.wav', 'trải chiếu', true],
  'wp-050': ['/audio/curriculum-v30/v30-s2-tr-ch-chai-toc.wav', 'chải tóc', true],
  'wp-051': ['/audio/curated-vi/ban.wav', 'bàn', false],
  'wp-052': ['/audio/v40-mega/v40-dual-011-la-bang.wav', 'lá bàng', true],
  'wp-055': ['/audio/v40-mega/v40-mp-002-than-cui.wav', 'than củi', true],
  'wp-056': ['/audio/v40-mega/v40-dual-017-lan-tim.wav', 'lan tím', true],
  'wp-057': ['/audio/curriculum-v30/v30-s2-hoi-nga-ban-do.wav', 'bản đồ', true],
  'wp-058': ['/audio/v39-expanded/v39-dual-056-khan-am.wav', 'khăn ấm', true],
  'wp-059': ['/audio/v40-mega/v40-mp-015-bun-non.wav', 'bùn non', true],
  'wp-060': ['/audio/v39-expanded/v39-mp-031-mat-ruoi.wav', 'mát rượi', true],
  'wp-061': ['/audio/v39-expanded/v39-mp-026-hat-gao.wav', 'hạt gạo', true],
  'wp-062': ['/audio/v39-expanded/v39-mp-026-hat-gao-foil.wav', 'hạc trắng', true],
  'wp-063': ['/audio/curated-vi/mat.wav', 'mắt', false],
  'wp-064': ['/audio/curriculum-v30/v30-s1-c-k-q-quat-giay.wav', 'quạt giấy', true],
  'wp-065': ['/audio/v39-expanded/v39-mp-040-tot-bung.wav', 'tốt bụng', true],
  'wp-066': ['/audio/v39-expanded/v39-mp-036-hop-mut.wav', 'hộp mứt', true],
  'wp-067': ['/audio/curated-vi/bat.wav', 'bát', false],
  'wp-068': ['/audio/v39-expanded/v39-mp-029-cat-bien.wav', 'cát biển', true],
  'wp-069': ['/audio/v40-mega/v40-mp-035-tot-dep.wav', 'tốt đẹp', true],
  'wp-070': ['/audio/v37-diverse/v37-mp-ng-bap-ngo.wav', 'bắp ngô', true],
  'wp-071': ['/audio/v40-mega/v40-cur-362-gio-hoc.wav', 'giờ học', true],
  'wp-072': ['/audio/curated-vi/ban.wav', 'bàn', false],
  'wp-073': ['/audio/v39-expanded/v39-mp-031-mat-ruoi.wav', 'mát rượi', true],
  'wp-074': ['/audio/v39-expanded/v39-mp-036-hop-mut.wav', 'hộp mứt', true],
  'wp-075': ['/audio/v40-mega/v40-cur-294-but-chi.wav', 'bút chì', true],
  'wp-081': ['/audio/curriculum-v30/v30-s2-hoi-nga-co-tich.wav', 'cổ tích', true],
  'wp-082': ['/audio/v40-mega/v40-mp-162-co-ao-foil.wav', 'cỗ Tết', true],
  'wp-083': ['/audio/curriculum-v30/v30-s2-hoi-nga-co-tich.wav', 'cổ tích', true],
  'wp-084': ['/audio/v40-mega/v40-mp-162-co-ao-foil.wav', 'cỗ Tết', true],
  'wp-085': ['/audio/v40-mega/v40-mp-164-ve-dep.wav', 'vẻ đẹp', true],
  'wp-086': ['/audio/curriculum-v30/v30-s2-hoi-nga-ve-tranh.wav', 'vẽ tranh', true],
  'wp-087': ['/audio/v40-mega/v40-mp-164-ve-dep.wav', 'vẻ đẹp', true],
  'wp-088': ['/audio/curriculum-v30/v30-s2-hoi-nga-ve-tranh.wav', 'vẽ tranh', true],
  'wp-089': ['/audio/curated-vi/sua.wav', 'sữa', false],
  'wp-090': ['/audio/v39-expanded/v39-mp-114-cua-tu.wav', 'cửa tủ', true],
  'wp-091': ['/audio/curriculum-v30/v30-s1-ng-ngh-nghi-he.wav', 'nghỉ hè', true],
  'wp-092': ['/audio/curriculum-v30/v30-s2-ng-ngh-nghi-ngoi.wav', 'nghĩ ngợi', true],
  'wp-093': ['/audio/v39-expanded/v39-dual-001-ba-ma.wav', 'ba má', true],
  'wp-095': ['/audio/ln-v1/ln-core-la.wav', 'lá', false],
  'wp-096': ['/audio/curriculum-v30/v30-s1-tr-ch-cha-la.wav', 'chà là', true],
  'wp-097': ['/audio/curated-vi/ca.wav', 'cá', false],
  'wp-098': ['/audio/v40-mega/v40-cur-424-ca-rot.wav', 'cà rốt', true],
  'wp-100': ['/audio/v40-mega/v40-mp-052-tham-ba.wav', 'thăm bà', true],
};

export function resolveStudioPairReferenceAudio(
  pair: StudioWordPairItem,
): StudioPairReferenceAudio | null {
  const row = STUDIO_PAIR_REFERENCE_MAP[pair.id];
  if (!row || row[0].endsWith('-south.wav')) return null;
  return { audioPath: row[0], spokenText: row[1], isCarrierCompound: row[2] };
}

export function useStudioReferenceAudioPlayer(resetKey: string) {
  const [isPlayingReference, setIsPlayingReference] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopReferenceAudio = useCallback(() => {
    if (watchdogRef.current !== null) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsPlayingReference(false);
  }, []);

  useEffect(() => {
    stopReferenceAudio();
    return () => {
      stopReferenceAudio();
    };
  }, [resetKey, stopReferenceAudio]);

  const toggleReferenceAudio = useCallback(
    (refAudio: StudioPairReferenceAudio | null) => {
      if (!refAudio) return;
      if (audioRef.current) {
        stopReferenceAudio();
        return;
      }
      if (typeof Audio === 'undefined') return;
      const resolved = resolveMediaHref('', refAudio.audioPath);
      if (!resolved) return;
      resumeSharedMediaAudioContext();
      const el = new Audio();
      configureCrossOriginSampleAudio(el, resolved);
      el.src = resolved;
      const settle = () => {
        if (watchdogRef.current !== null) {
          clearTimeout(watchdogRef.current);
          watchdogRef.current = null;
        }
        audioRef.current = null;
        setIsPlayingReference(false);
      };
      watchdogRef.current = setTimeout(settle, 6500);
      el.onended = settle;
      el.onerror = settle;
      audioRef.current = el;
      setIsPlayingReference(true);
      void el.play().catch(settle);
    },
    [stopReferenceAudio],
  );

  return { isPlayingReference, stopReferenceAudio, toggleReferenceAudio };
}
