import {
  formatVietnameseG2pUnitDisplay,
  type VietnameseG2pUnitKind,
} from '@speakup/contracts';

export type HocG2pUnitKind = VietnameseG2pUnitKind;

export function formatHocG2pUnitDisplay(
  unitKind: HocG2pUnitKind,
  rawCode: string,
  syllableText?: string,
): string {
  return formatVietnameseG2pUnitDisplay(unitKind, rawCode, syllableText);
}

export { formatVietnameseG2pUnitDisplay };
