import type { EthnicRegionalNoteId } from '../_ui/session-store';

export interface EthnicRegionalNotePreset {
  readonly id: EthnicRegionalNoteId;
  readonly labelVi: string;
  readonly defaultTipVi: string;
  readonly toneTipVi: string;
  readonly codaTipVi: string;
  readonly initialTipVi: string;
}

export const ETHNIC_L1_REGIONAL_PRESETS: readonly EthnicRegionalNotePreset[] = [
  {
    id: 'general_north',
    labelVi: 'Chung vùng cao phía Bắc',
    defaultTipVi:
      'Giữ khẩu hình khép gọn âm cuối (-m/-p, -n/-t, -ng/-c) và đưa tay theo 6 đường thanh chậm 0,8×.',
    toneTipVi:
      'Đưa bàn tay theo ký hiệu 6 thanh điệu chậm 0,8×: thanh hỏi hạ mềm rồi nâng nhẹ, thanh ngã nhấn giữa rồi vươn cao.',
    codaTipVi:
      'Kỹ thuật giữ khẩu hình: khép môi (-m/-p), chạm đầu lưỡi lợi trên (-n/-t) hoặc nâng gốc lưỡi (-ng/-c) ở cuối tiếng.',
    initialTipVi:
      'Nghe mẫu Bắc Bộ chậm 0,8× trước khi nói để đặt đúng vị trí đầu lưỡi và độ mở luồng hơi.',
  },
  {
    id: 'tay_nung',
    labelVi: 'Nhóm Tày – Nùng',
    defaultTipVi:
      'Gợi ý Tày – Nùng: tách đầu lưỡi L cho hơi thoát qua hai bên lưỡi, phân biệt N ngân mũi và đưa tay phân biệt thanh hỏi với thanh ngã.',
    toneTipVi:
      'Gợi ý Tày – Nùng: đưa tay vẽ đường lượn xuống rồi vuốt nhẹ lên cho thanh hỏi và nhấn nhịp giữa rồi vươn cao cho thanh ngã.',
    codaTipVi:
      'Gợi ý Tày – Nùng: giữ khẩu hình cuối tiếng rõ nét, phân biệt đầu lưỡi chạm lợi (-n/-t) với gốc lưỡi (-ng/-c).',
    initialTipVi:
      'Gợi ý Tày – Nùng: với âm L hãy chạm nhẹ đầu lưỡi vào lợi trên để hơi thoát hai bên lưỡi ra miệng; với âm N giữ đầu lưỡi áp lợi trên để ngân mũi.',
  },
  {
    id: 'thai_muong',
    labelVi: 'Nhóm Thái – Mường',
    defaultTipVi:
      'Gợi ý Thái – Mường: chú ý độ cong lưỡi TR/CH, luồng hơi nhẹ S/X và ký hiệu tay cho nhóm thanh hỏi, thanh ngã, thanh nặng.',
    toneTipVi:
      'Gợi ý Thái – Mường: dùng chuyển động tay phân biệt thanh hỏi uốn mềm, thanh ngã vươn cao nửa sau và thanh nặng dứt gọn.',
    codaTipVi:
      'Gợi ý Thái – Mường: giữ khẩu hình khép dứt khoát âm cuối (-p, -t, -c, -n, -ng) thêm một nhịp ngắn trước khi nghỉ.',
    initialTipVi:
      'Gợi ý Thái – Mường: uốn nhẹ đầu lưỡi lên vòm miệng trên cho TR và S; nâng mặt lưỡi chạm nhẹ vòm miệng trên cho CH và đặt đầu lưỡi sau răng cửa dưới cho X.',
  },
  {
    id: 'hmong_dao',
    labelVi: "Nhóm H'Mông – Dao",
    defaultTipVi:
      "Gợi ý H'Mông – Dao: áp dụng kỹ thuật giữ khẩu hình khép dứt khoát âm cuối (-m/-p, -n/-t, -ng/-c) và đưa tay 6 thanh chậm 0,8×.",
    toneTipVi:
      "Gợi ý H'Mông – Dao: kết hợp nghe chậm 0,8× với ký hiệu đưa tay 6 thanh điệu để giữ trọn đường cao độ cuối tiếng.",
    codaTipVi:
      "Gợi ý H'Mông – Dao: giữ khẩu hình khép dứt khoát hai môi (-m/-p), đầu lưỡi (-n/-t) hoặc gốc lưỡi (-ng/-c), không mở sớm.",
    initialTipVi:
      "Gợi ý H'Mông – Dao: nghe mẫu Bắc Bộ chậm 0,8× rồi giữ nguyên vị trí môi và lưỡi từ đầu tiếng tới nhịp khép cuối.",
  },
] as const;

export function getEthnicRegionalPreset(
  noteId: EthnicRegionalNoteId,
): EthnicRegionalNotePreset {
  return (
    ETHNIC_L1_REGIONAL_PRESETS.find(item => item.id === noteId) ??
    ETHNIC_L1_REGIONAL_PRESETS[0]!
  );
}

export function resolveEthnicRegionalTip(
  noteId: EthnicRegionalNoteId,
  phonologicalPair = '',
): string {
  const preset = getEthnicRegionalPreset(noteId);
  const pair = phonologicalPair.trim().toLocaleLowerCase('vi-VN');
  if (
    pair === 'tone' ||
    pair === 'tones-6' ||
    pair === 'hỏi/ngã' ||
    pair === 'sắc/huyền'
  ) {
    return preset.toneTipVi;
  }
  if (
    pair.includes('final_coda') ||
    pair === 'coda' ||
    pair === 'n/ng' ||
    pair === 't/c' ||
    pair === 'm/p'
  ) {
    return preset.codaTipVi;
  }
  if (pair === 'l/n' || pair === 's/x' || pair === 'tr/ch' || pair === 'r/d/gi') {
    return preset.initialTipVi;
  }
  return preset.defaultTipVi;
}
