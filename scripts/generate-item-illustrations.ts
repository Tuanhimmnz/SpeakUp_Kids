import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTENT_TOPICS_30,
  stripVietnameseDiacritics,
  type ContentTopic,
} from '../packages/contracts/src/vietnamese.js';

export type SubjectArchetype =
  | 'cat'
  | 'dog'
  | 'chicken'
  | 'duck'
  | 'cow'
  | 'buffalo'
  | 'horse'
  | 'elephant'
  | 'pig'
  | 'sheep_goat'
  | 'deer'
  | 'monkey'
  | 'woodland_animal'
  | 'rabbit'
  | 'bear'
  | 'frog'
  | 'turtle'
  | 'fish'
  | 'whale_dolphin'
  | 'octopus'
  | 'crab_shrimp'
  | 'shell_coral'
  | 'bird'
  | 'peacock'
  | 'butterfly'
  | 'bee'
  | 'insect'
  | 'car'
  | 'bus'
  | 'truck'
  | 'train'
  | 'bicycle'
  | 'boat'
  | 'airplane'
  | 'wheel'
  | 'apple'
  | 'banana'
  | 'citrus'
  | 'watermelon'
  | 'tropical_fruit'
  | 'bread'
  | 'steamed_bun'
  | 'banh_chung'
  | 'rice_bowl'
  | 'noodle_soup'
  | 'milk'
  | 'cup_drink'
  | 'egg'
  | 'corn'
  | 'potato_root'
  | 'carrot'
  | 'green_veg'
  | 'hand'
  | 'finger'
  | 'arm'
  | 'foot'
  | 'knee_leg'
  | 'eye'
  | 'nose'
  | 'mouth_lips'
  | 'smile'
  | 'teeth'
  | 'ear'
  | 'hair'
  | 'face'
  | 'family'
  | 'friends_people'
  | 'coat'
  | 'pants'
  | 'dress'
  | 'hat'
  | 'shoes'
  | 'table'
  | 'chair'
  | 'bed'
  | 'pillow'
  | 'house'
  | 'window'
  | 'gate_door'
  | 'school'
  | 'chalkboard'
  | 'book'
  | 'pen_pencil'
  | 'scissors'
  | 'clock'
  | 'cutting_board'
  | 'pot_pan'
  | 'utensils'
  | 'balloon'
  | 'ball'
  | 'kite_toy'
  | 'music'
  | 'circle_shape'
  | 'square_cube'
  | 'star_shape'
  | 'line_angle'
  | 'lamp_lantern'
  | 'sun'
  | 'morning'
  | 'moon'
  | 'sky_cloud'
  | 'rainbow'
  | 'rain'
  | 'wind'
  | 'tree'
  | 'leaf'
  | 'grass'
  | 'flower'
  | 'lotus'
  | 'forest'
  | 'garden'
  | 'mountain'
  | 'river_stream'
  | 'lake_pond'
  | 'sea_beach'
  | 'road'
  | 'spring'
  | 'winter'
  | 'wing';

interface CardPalette {
  bg: string;
  border: string;
  ground: string;
  shadow: string;
  accent: string;
  backdropKind: 'meadow' | 'sky' | 'water' | 'room' | 'warm';
}

const PALETTES: Record<CardPalette['backdropKind'], readonly Omit<CardPalette, 'backdropKind'>[]> = {
  meadow: [
    { bg: '#F1FBF4', border: '#BBE8C8', ground: '#BDE8C6', shadow: '#7BC490', accent: '#3B9E62' },
    { bg: '#F6FBE9', border: '#D3E8A8', ground: '#D4EBA6', shadow: '#96BE58', accent: '#629425' },
    { bg: '#EEFAF8', border: '#B2E2DC', ground: '#BAE6DF', shadow: '#6EB8AD', accent: '#2D8C7F' },
  ],
  sky: [
    { bg: '#EEF7FF', border: '#B9DCFB', ground: '#CDE6FE', shadow: '#7DB8EC', accent: '#3685D6' },
    { bg: '#F2F5FF', border: '#C5D2FC', ground: '#D5DFFD', shadow: '#8DA4E8', accent: '#4C6AD6' },
    { bg: '#FFF8EB', border: '#F8DFAA', ground: '#FDE6B6', shadow: '#E2B662', accent: '#E08A1E' },
  ],
  water: [
    { bg: '#EAF8FD', border: '#ADE0F4', ground: '#9AD9F3', shadow: '#54B0D8', accent: '#1D84B5' },
    { bg: '#ECFAF9', border: '#AEE5DF', ground: '#9BE0D9', shadow: '#52B5AB', accent: '#1B8A7E' },
  ],
  room: [
    { bg: '#FFF7F0', border: '#F5D6BC', ground: '#F5DEC9', shadow: '#CFA480', accent: '#C96F32' },
    { bg: '#FDF4F8', border: '#F1C8DA', ground: '#F4D5E3', shadow: '#C98FAD', accent: '#B84B82' },
    { bg: '#F7F4FE', border: '#D7CCF8', ground: '#E1D8FA', shadow: '#9E8FD1', accent: '#6A52B8' },
  ],
  warm: [
    { bg: '#FFF6EC', border: '#F7D8B5', ground: '#F8E0C2', shadow: '#D4A876', accent: '#D97228' },
    { bg: '#FFF3F3', border: '#F6C8C8', ground: '#F8D4D4', shadow: '#D18E8E', accent: '#D64545' },
    { bg: '#FEFBEA', border: '#F3E3A2', ground: '#F5E8B2', shadow: '#CBB65E', accent: '#C9961A' },
  ],
};

function escapeXml(value: string): string {
  return value
    .normalize('NFC')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function slugify(value: string): string {
  return stripVietnameseDiacritics(value.normalize('NFC').toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function hashInt(seed: string): number {
  const hex = createHash('sha256').update(seed, 'utf8').digest('hex').slice(0, 8);
  return parseInt(hex, 16) >>> 0;
}

function pickPalette(kind: CardPalette['backdropKind'], seed: string): CardPalette {
  const list = PALETTES[kind];
  const base = list[hashInt(seed) % list.length];
  return { ...base, backdropKind: kind };
}

function renderCardFrame(escapedLabel: string, palette: CardPalette, body: string): string {
  let backdrop = '';
  if (palette.backdropKind === 'water') {
    backdrop = `  <path d="M 16 172 Q 68 160 120 172 T 224 172 L 224 206 Q 224 224 206 224 L 34 224 Q 16 224 16 206 Z" fill="${palette.ground}" opacity="0.55"/>
  <path d="M 38 190 Q 78 182 118 190 T 198 190" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity="0.7"/>`;
  } else if (palette.backdropKind === 'sky') {
    backdrop = `  <circle cx="190" cy="48" r="24" fill="#FFFFFF" opacity="0.55"/>
  <ellipse cx="62" cy="52" rx="26" ry="13" fill="#FFFFFF" opacity="0.6"/>
  <ellipse cx="120" cy="198" rx="68" ry="12" fill="${palette.shadow}" opacity="0.24"/>`;
  } else {
    backdrop = `  <path d="M 20 186 Q 120 170 220 186 L 220 206 Q 220 222 204 222 L 36 222 Q 20 222 20 206 Z" fill="${palette.ground}" opacity="0.52"/>
  <ellipse cx="120" cy="194" rx="64" ry="11" fill="${palette.shadow}" opacity="0.32"/>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="${escapedLabel}">
  <title>${escapedLabel}</title>
  <rect width="240" height="240" rx="36" fill="${palette.bg}"/>
  <rect x="8" y="8" width="224" height="224" rx="30" fill="none" stroke="${palette.border}" stroke-width="2" opacity="0.75"/>
${backdrop}
${body}
</svg>\n`;
}

function renderAnimalArchetype(arch: SubjectArchetype, variant: number): string {
  switch (arch) {
    case 'cat': {
      const coat = ['#F5A65B', '#F2B880', '#94A3B8', '#F6AD7B'][variant % 4];
      const stripe = '#C97332';
      return `  <path d="M 164 166 Q 202 158 198 124 Q 196 110 184 116" fill="none" stroke="${coat}" stroke-width="14" stroke-linecap="round"/>
  <ellipse cx="120" cy="160" rx="44" ry="34" fill="${coat}"/>
  <path d="M 78 96 L 68 50 L 106 76 Z" fill="${coat}" stroke="#7C4A24" stroke-width="3" stroke-linejoin="round"/>
  <path d="M 162 96 L 172 50 L 134 76 Z" fill="${coat}" stroke="#7C4A24" stroke-width="3" stroke-linejoin="round"/>
  <path d="M 82 90 L 76 60 L 100 78 Z" fill="#F9A8B8"/>
  <path d="M 158 90 L 164 60 L 140 78 Z" fill="#F9A8B8"/>
  <ellipse cx="120" cy="108" rx="48" ry="42" fill="${coat}" stroke="#7C4A24" stroke-width="3"/>
  <path d="M 110 70 L 120 84 L 130 70" fill="none" stroke="${stripe}" stroke-width="4" stroke-linecap="round"/>
  <circle cx="101" cy="106" r="7" fill="#1E293B"/>
  <circle cx="139" cy="106" r="7" fill="#1E293B"/>
  <circle cx="99" cy="103" r="2.5" fill="#FFFFFF"/>
  <circle cx="137" cy="103" r="2.5" fill="#FFFFFF"/>
  <polygon points="114,117 126,117 120,124" fill="#EC6B86"/>
  <path d="M 120 124 L 120 130 M 106 129 Q 114 136 120 130 Q 126 136 134 129" fill="none" stroke="#5C3A21" stroke-width="3" stroke-linecap="round"/>
  <path d="M 76 114 L 52 110 M 76 122 L 50 124 M 164 114 L 188 110 M 164 122 L 190 124" stroke="#7C4A24" stroke-width="2.6" stroke-linecap="round"/>
  <ellipse cx="98" cy="186" rx="13" ry="8" fill="#FFF7ED"/>
  <ellipse cx="142" cy="186" rx="13" ry="8" fill="#FFF7ED"/>`;
    }
    case 'dog': {
      const coat = ['#D99B66', '#E5B17E', '#C48452'][variant % 3];
      return `  <path d="M 164 154 Q 196 140 192 112" fill="none" stroke="${coat}" stroke-width="13" stroke-linecap="round"/>
  <ellipse cx="122" cy="160" rx="45" ry="34" fill="${coat}"/>
  <ellipse cx="74" cy="108" rx="16" ry="32" transform="rotate(14 74 108)" fill="#8C532B"/>
  <ellipse cx="166" cy="108" rx="16" ry="32" transform="rotate(-14 166 108)" fill="#8C532B"/>
  <circle cx="120" cy="104" r="44" fill="${coat}" stroke="#7A4824" stroke-width="3"/>
  <ellipse cx="120" cy="118" rx="24" ry="18" fill="#FFF3E0"/>
  <circle cx="103" cy="96" r="6.5" fill="#1E293B"/>
  <circle cx="137" cy="96" r="6.5" fill="#1E293B"/>
  <circle cx="101" cy="94" r="2.3" fill="#FFFFFF"/>
  <circle cx="135" cy="94" r="2.3" fill="#FFFFFF"/>
  <ellipse cx="120" cy="112" rx="9" ry="6.5" fill="#292524"/>
  <path d="M 108 124 Q 120 134 132 124" fill="none" stroke="#5C3A21" stroke-width="3" stroke-linecap="round"/>
  <path d="M 115 129 Q 120 142 125 129" fill="#F4728C"/>
  <rect x="92" y="139" width="56" height="10" rx="5" fill="#EF4444"/>
  <circle cx="120" cy="151" r="6" fill="#FBBF24"/>`;
    }
    case 'chicken': {
      return `  <path d="M 68 128 Q 44 106 58 88 Q 74 96 82 114" fill="#EA580C"/>
  <ellipse cx="122" cy="138" rx="46" ry="40" fill="#FBBF24" stroke="#B45309" stroke-width="3"/>
  <circle cx="146" cy="92" r="28" fill="#FCD34D" stroke="#B45309" stroke-width="3"/>
  <path d="M 132 66 Q 136 48 146 60 Q 154 46 160 62 Q 170 52 166 68" fill="#EF4444" stroke="#B91C1C" stroke-width="2"/>
  <polygon points="172,88 194,95 172,103" fill="#F97316"/>
  <ellipse cx="168" cy="108" rx="6" ry="9" fill="#EF4444"/>
  <circle cx="152" cy="88" r="5" fill="#1E293B"/>
  <path d="M 96 134 Q 118 118 138 136 Q 120 158 96 134 Z" fill="#F59E0B"/>
  <line x1="112" y1="176" x2="108" y2="196" stroke="#D97706" stroke-width="4" stroke-linecap="round"/>
  <line x1="136" y1="176" x2="140" y2="196" stroke="#D97706" stroke-width="4" stroke-linecap="round"/>`;
    }
    case 'duck': {
      return `  <ellipse cx="118" cy="144" rx="48" ry="34" fill="#FDE047" stroke="#CA8A04" stroke-width="3"/>
  <path d="M 72 138 L 56 122 L 82 128 Z" fill="#FACC15"/>
  <circle cx="150" cy="96" r="27" fill="#FDE047" stroke="#CA8A04" stroke-width="3"/>
  <path d="M 173 92 Q 198 92 196 102 Q 194 108 172 106 Z" fill="#FB923C" stroke="#C2410C" stroke-width="2"/>
  <circle cx="156" cy="90" r="5" fill="#1E293B"/>
  <circle cx="154" cy="88" r="1.8" fill="#FFFFFF"/>
  <path d="M 94 140 Q 118 126 136 144 Q 116 160 94 140 Z" fill="#FACC15" stroke="#CA8A04" stroke-width="2"/>
  <path d="M 56 178 Q 92 168 124 178 T 192 178" fill="none" stroke="#38BDF8" stroke-width="5" stroke-linecap="round"/>`;
    }
    case 'cow': {
      return `  <ellipse cx="120" cy="156" rx="50" ry="34" fill="#FFFFFF" stroke="#475569" stroke-width="3"/>
  <ellipse cx="98" cy="152" rx="16" ry="12" fill="#334155"/>
  <ellipse cx="144" cy="162" rx="14" ry="10" fill="#334155"/>
  <path d="M 84 68 Q 74 48 92 56" fill="#FDE68A" stroke="#92400E" stroke-width="3" stroke-linecap="round"/>
  <path d="M 156 68 Q 166 48 148 56" fill="#FDE68A" stroke="#92400E" stroke-width="3" stroke-linecap="round"/>
  <ellipse cx="72" cy="88" rx="14" ry="8" fill="#FFFFFF" stroke="#475569" stroke-width="2.5"/>
  <ellipse cx="168" cy="88" rx="14" ry="8" fill="#FFFFFF" stroke="#475569" stroke-width="2.5"/>
  <ellipse cx="120" cy="96" rx="42" ry="36" fill="#FFFFFF" stroke="#475569" stroke-width="3"/>
  <path d="M 92 66 Q 112 82 104 98 Q 84 92 84 76 Z" fill="#334155"/>
  <ellipse cx="120" cy="114" rx="30" ry="19" fill="#FBCFE8" stroke="#DB2777" stroke-width="2"/>
  <circle cx="104" cy="88" r="5.5" fill="#1E293B"/>
  <circle cx="136" cy="88" r="5.5" fill="#1E293B"/>
  <circle cx="109" cy="112" r="4" fill="#9D174D"/>
  <circle cx="131" cy="112" r="4" fill="#9D174D"/>
  <path d="M 110 122 Q 120 128 130 122" fill="none" stroke="#9D174D" stroke-width="2.5" stroke-linecap="round"/>`;
    }
    case 'buffalo': {
      return `  <ellipse cx="120" cy="156" rx="52" ry="34" fill="#64748B" stroke="#334155" stroke-width="3"/>
  <path d="M 84 74 Q 44 54 54 92 Q 62 76 84 86 Z" fill="#334155" stroke="#1E293B" stroke-width="2.5"/>
  <path d="M 156 74 Q 196 54 186 92 Q 178 76 156 86 Z" fill="#334155" stroke="#1E293B" stroke-width="2.5"/>
  <ellipse cx="120" cy="102" rx="42" ry="35" fill="#64748B" stroke="#334155" stroke-width="3"/>
  <ellipse cx="120" cy="120" rx="28" ry="17" fill="#94A3B8" stroke="#475569" stroke-width="2"/>
  <circle cx="103" cy="94" r="5.5" fill="#0F172A"/>
  <circle cx="137" cy="94" r="5.5" fill="#0F172A"/>
  <circle cx="110" cy="118" r="4" fill="#1E293B"/>
  <circle cx="130" cy="118" r="4" fill="#1E293B"/>
  <path d="M 60 188 L 66 172 L 72 188 M 168 188 L 174 172 L 180 188" fill="none" stroke="#16A34A" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'horse': {
      return `  <path d="M 72 146 Q 46 152 52 178" fill="none" stroke="#78350F" stroke-width="10" stroke-linecap="round"/>
  <ellipse cx="114" cy="150" rx="46" ry="30" fill="#B45309" stroke="#78350F" stroke-width="3"/>
  <path d="M 136 128 L 150 74 L 176 84 L 160 138 Z" fill="#B45309"/>
  <path d="M 134 118 Q 124 88 144 68" fill="none" stroke="#581C0C" stroke-width="10" stroke-linecap="round"/>
  <ellipse cx="164" cy="84" rx="24" ry="16" transform="rotate(18 164 84)" fill="#B45309" stroke="#78350F" stroke-width="3"/>
  <polygon points="148,66 154,48 162,68" fill="#B45309" stroke="#78350F" stroke-width="2"/>
  <circle cx="164" cy="80" r="4.5" fill="#1E293B"/>
  <ellipse cx="182" cy="90" rx="8" ry="7" fill="#FDE68A"/>
  <rect x="82" y="172" width="10" height="22" rx="4" fill="#78350F"/>
  <rect x="132" y="172" width="10" height="22" rx="4" fill="#78350F"/>`;
    }
    case 'elephant': {
      return `  <ellipse cx="64" cy="108" rx="28" ry="38" fill="#94A3B8" stroke="#475569" stroke-width="3"/>
  <ellipse cx="66" cy="110" rx="18" ry="26" fill="#FBCFE8"/>
  <ellipse cx="176" cy="108" rx="28" ry="38" fill="#94A3B8" stroke="#475569" stroke-width="3"/>
  <ellipse cx="174" cy="110" rx="18" ry="26" fill="#FBCFE8"/>
  <ellipse cx="120" cy="158" rx="46" ry="34" fill="#94A3B8" stroke="#475569" stroke-width="3"/>
  <circle cx="120" cy="104" r="40" fill="#94A3B8" stroke="#475569" stroke-width="3"/>
  <circle cx="104" cy="96" r="5.5" fill="#1E293B"/>
  <circle cx="136" cy="96" r="5.5" fill="#1E293B"/>
  <path d="M 120 112 Q 118 156 146 156 Q 158 156 154 144" fill="none" stroke="#94A3B8" stroke-width="18" stroke-linecap="round"/>
  <path d="M 120 112 Q 118 156 146 156 Q 158 156 154 144" fill="none" stroke="#475569" stroke-width="3" stroke-linecap="round"/>
  <path d="M 102 124 Q 92 136 98 142" fill="none" stroke="#FEFCE8" stroke-width="6" stroke-linecap="round"/>`;
    }
    case 'pig': {
      return `  <path d="M 172 150 Q 190 142 184 130 Q 176 124 184 118" fill="none" stroke="#F472B6" stroke-width="5" stroke-linecap="round"/>
  <ellipse cx="120" cy="148" rx="52" ry="38" fill="#FBCFE8" stroke="#DB2777" stroke-width="3"/>
  <polygon points="82,78 72,54 102,68" fill="#F9A8D4" stroke="#DB2777" stroke-width="2.5"/>
  <polygon points="158,78 168,54 138,68" fill="#F9A8D4" stroke="#DB2777" stroke-width="2.5"/>
  <circle cx="120" cy="104" r="42" fill="#FBCFE8" stroke="#DB2777" stroke-width="3"/>
  <ellipse cx="120" cy="114" rx="20" ry="14" fill="#F472B6"/>
  <circle cx="113" cy="114" r="4" fill="#831843"/>
  <circle cx="127" cy="114" r="4" fill="#831843"/>
  <circle cx="102" cy="94" r="5.5" fill="#1E293B"/>
  <circle cx="138" cy="94" r="5.5" fill="#1E293B"/>`;
    }
    case 'sheep_goat': {
      return `  <circle cx="88" cy="138" r="24" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <circle cx="152" cy="138" r="24" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <circle cx="120" cy="148" r="30" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <circle cx="104" cy="120" r="24" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <circle cx="136" cy="120" r="24" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <ellipse cx="120" cy="100" rx="30" ry="32" fill="#475569"/>
  <circle cx="120" cy="70" r="18" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <circle cx="110" cy="98" r="4.5" fill="#FFFFFF"/>
  <circle cx="130" cy="98" r="4.5" fill="#FFFFFF"/>
  <path d="M 112 114 Q 120 120 128 114" fill="none" stroke="#FBCFE8" stroke-width="3" stroke-linecap="round"/>
  <rect x="98" y="172" width="9" height="20" rx="4" fill="#334155"/>
  <rect x="133" y="172" width="9" height="20" rx="4" fill="#334155"/>`;
    }
    case 'deer': {
      return `  <path d="M 96 68 L 80 42 M 88 54 L 72 52 M 144 68 L 160 42 M 152 54 L 168 52" stroke="#78350F" stroke-width="5" stroke-linecap="round"/>
  <ellipse cx="120" cy="154" rx="44" ry="30" fill="#D97706" stroke="#92400E" stroke-width="3"/>
  <circle cx="104" cy="148" r="4" fill="#FEF3C7"/>
  <circle cx="134" cy="154" r="4" fill="#FEF3C7"/>
  <circle cx="120" cy="102" r="36" fill="#F59E0B" stroke="#92400E" stroke-width="3"/>
  <ellipse cx="120" cy="114" rx="18" ry="13" fill="#FEF3C7"/>
  <circle cx="106" cy="96" r="5" fill="#1E293B"/>
  <circle cx="134" cy="96" r="5" fill="#1E293B"/>
  <circle cx="120" cy="110" r="5" fill="#451A03"/>`;
    }
    case 'monkey': {
      return `  <path d="M 164 162 Q 202 152 194 116 Q 190 100 178 110" fill="none" stroke="#92400E" stroke-width="9" stroke-linecap="round"/>
  <circle cx="74" cy="104" r="18" fill="#92400E"/>
  <circle cx="74" cy="104" r="11" fill="#FDE68A"/>
  <circle cx="166" cy="104" r="18" fill="#92400E"/>
  <circle cx="166" cy="104" r="11" fill="#FDE68A"/>
  <ellipse cx="120" cy="158" rx="38" ry="30" fill="#92400E"/>
  <ellipse cx="120" cy="160" rx="22" ry="20" fill="#FDE68A"/>
  <circle cx="120" cy="102" r="40" fill="#92400E"/>
  <circle cx="108" cy="94" r="16" fill="#FDE68A"/>
  <circle cx="132" cy="94" r="16" fill="#FDE68A"/>
  <ellipse cx="120" cy="114" rx="26" ry="18" fill="#FDE68A"/>
  <circle cx="107" cy="94" r="5" fill="#1E293B"/>
  <circle cx="133" cy="94" r="5" fill="#1E293B"/>
  <path d="M 106 118 Q 120 128 134 118" fill="none" stroke="#581C0C" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'woodland_animal': {
      return `  <path d="M 156 164 Q 204 148 192 98 Q 176 92 162 126" fill="#EA580C" stroke="#9A3412" stroke-width="3"/>
  <circle cx="190" cy="104" r="10" fill="#FFF7ED"/>
  <ellipse cx="116" cy="156" rx="40" ry="30" fill="#EA580C" stroke="#9A3412" stroke-width="3"/>
  <polygon points="82,86 72,50 104,72" fill="#EA580C" stroke="#9A3412" stroke-width="2.5"/>
  <polygon points="150,86 160,50 128,72" fill="#EA580C" stroke="#9A3412" stroke-width="2.5"/>
  <polygon points="74,104 116,70 158,104 116,136" fill="#EA580C" stroke="#9A3412" stroke-width="3"/>
  <polygon points="86,108 116,134 146,108 116,118" fill="#FFF7ED"/>
  <circle cx="102" cy="100" r="5" fill="#1E293B"/>
  <circle cx="130" cy="100" r="5" fill="#1E293B"/>
  <circle cx="116" cy="126" r="5" fill="#1E293B"/>`;
    }
    case 'rabbit': {
      return `  <ellipse cx="98" cy="64" rx="13" ry="36" transform="rotate(-8 98 64)" fill="#FFFFFF" stroke="#94A3B8" stroke-width="3"/>
  <ellipse cx="98" cy="66" rx="7" ry="24" transform="rotate(-8 98 66)" fill="#FBCFE8"/>
  <ellipse cx="142" cy="64" rx="13" ry="36" transform="rotate(8 142 64)" fill="#FFFFFF" stroke="#94A3B8" stroke-width="3"/>
  <ellipse cx="142" cy="66" rx="7" ry="24" transform="rotate(8 142 66)" fill="#FBCFE8"/>
  <circle cx="164" cy="164" r="14" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <ellipse cx="120" cy="158" rx="42" ry="32" fill="#FFFFFF" stroke="#94A3B8" stroke-width="3"/>
  <circle cx="120" cy="112" r="38" fill="#FFFFFF" stroke="#94A3B8" stroke-width="3"/>
  <circle cx="105" cy="106" r="5.5" fill="#1E293B"/>
  <circle cx="135" cy="106" r="5.5" fill="#1E293B"/>
  <polygon points="115,116 125,116 120,122" fill="#F472B6"/>
  <path d="M 110 126 Q 120 132 130 126" fill="none" stroke="#64748B" stroke-width="2.5" stroke-linecap="round"/>`;
    }
    case 'bear': {
      return `  <circle cx="82" cy="72" r="18" fill="#A16207" stroke="#713F12" stroke-width="3"/>
  <circle cx="82" cy="72" r="9" fill="#FDE68A"/>
  <circle cx="158" cy="72" r="18" fill="#A16207" stroke="#713F12" stroke-width="3"/>
  <circle cx="158" cy="72" r="9" fill="#FDE68A"/>
  <ellipse cx="120" cy="158" rx="46" ry="36" fill="#A16207" stroke="#713F12" stroke-width="3"/>
  <ellipse cx="120" cy="160" rx="26" ry="22" fill="#FDE68A"/>
  <circle cx="120" cy="106" r="42" fill="#A16207" stroke="#713F12" stroke-width="3"/>
  <ellipse cx="120" cy="116" rx="20" ry="15" fill="#FDE68A"/>
  <circle cx="104" cy="96" r="5.5" fill="#1E293B"/>
  <circle cx="136" cy="96" r="5.5" fill="#1E293B"/>
  <ellipse cx="120" cy="111" rx="8" ry="5.5" fill="#451A03"/>
  <path d="M 111 122 Q 120 128 129 122" fill="none" stroke="#451A03" stroke-width="2.8" stroke-linecap="round"/>`;
    }
    case 'frog': {
      return `  <ellipse cx="120" cy="144" rx="54" ry="38" fill="#4ADE80" stroke="#15803D" stroke-width="3"/>
  <ellipse cx="120" cy="154" rx="34" ry="22" fill="#DCFCE7"/>
  <circle cx="92" cy="98" r="18" fill="#4ADE80" stroke="#15803D" stroke-width="3"/>
  <circle cx="148" cy="98" r="18" fill="#4ADE80" stroke="#15803D" stroke-width="3"/>
  <circle cx="92" cy="96" r="8" fill="#1E293B"/>
  <circle cx="148" cy="96" r="8" fill="#1E293B"/>
  <circle cx="90" cy="93" r="2.5" fill="#FFFFFF"/>
  <circle cx="146" cy="93" r="2.5" fill="#FFFFFF"/>
  <path d="M 94 134 Q 120 152 146 134" fill="none" stroke="#15803D" stroke-width="4" stroke-linecap="round"/>`;
    }
    case 'turtle': {
      return `  <ellipse cx="176" cy="134" rx="22" ry="16" fill="#86EFAC" stroke="#15803D" stroke-width="3"/>
  <circle cx="184" cy="130" r="4" fill="#1E293B"/>
  <path d="M 56 146 Q 116 74 166 146 Z" fill="#16A34A" stroke="#14532D" stroke-width="3"/>
  <path d="M 84 146 L 98 112 L 128 112 L 142 146" fill="none" stroke="#BBF7D0" stroke-width="3"/>
  <rect x="64" y="146" width="108" height="12" rx="6" fill="#FDE047" stroke="#15803D" stroke-width="2.5"/>
  <ellipse cx="82" cy="166" rx="12" ry="9" fill="#86EFAC" stroke="#15803D" stroke-width="2.5"/>
  <ellipse cx="144" cy="166" rx="12" ry="9" fill="#86EFAC" stroke="#15803D" stroke-width="2.5"/>`;
    }
    case 'fish': {
      const bodyFill = ['#FB923C', '#FBBF24', '#38BDF8'][variant % 3];
      return `  <polygon points="168,124 206,96 198,124 206,152" fill="${bodyFill}" stroke="#9A3412" stroke-width="3" stroke-linejoin="round"/>
  <path d="M 104 90 Q 122 66 142 90 Z" fill="#F97316" stroke="#9A3412" stroke-width="2.5"/>
  <path d="M 110 156 Q 126 176 142 156 Z" fill="#F97316" stroke="#9A3412" stroke-width="2.5"/>
  <ellipse cx="116" cy="124" rx="58" ry="36" fill="${bodyFill}" stroke="#9A3412" stroke-width="3"/>
  <path d="M 94 96 Q 108 124 94 152" fill="none" stroke="#FED7AA" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M 122 104 Q 134 124 122 144 M 142 108 Q 152 124 142 140" fill="none" stroke="#FED7AA" stroke-width="3" stroke-linecap="round"/>
  <circle cx="80" cy="116" r="6" fill="#1E293B"/>
  <circle cx="78" cy="114" r="2" fill="#FFFFFF"/>
  <circle cx="50" cy="96" r="5" fill="#BAE6FD"/>
  <circle cx="42" cy="78" r="7" fill="#BAE6FD"/>`;
    }
    case 'whale_dolphin': {
      return `  <path d="M 106 78 Q 98 54 82 58 M 106 78 Q 114 54 130 58" fill="none" stroke="#38BDF8" stroke-width="4" stroke-linecap="round"/>
  <path d="M 52 134 Q 56 84 116 84 Q 162 84 178 126 L 204 110 L 196 136 L 206 154 L 176 144 Q 140 162 82 158 Q 52 156 52 134 Z" fill="#3B82F6" stroke="#1D4ED8" stroke-width="3" stroke-linejoin="round"/>
  <path d="M 58 140 Q 98 156 156 144" fill="none" stroke="#DBEAFE" stroke-width="8" stroke-linecap="round"/>
  <circle cx="82" cy="118" r="5.5" fill="#0F172A"/>
  <circle cx="80" cy="116" r="2" fill="#FFFFFF"/>`;
    }
    case 'octopus': {
      return `  <path d="M 88 136 Q 52 142 46 168 Q 44 180 58 176" fill="none" stroke="#E879F9" stroke-width="11" stroke-linecap="round"/>
  <path d="M 96 142 Q 66 164 68 188" fill="none" stroke="#D946EF" stroke-width="11" stroke-linecap="round"/>
  <path d="M 106 146 Q 88 174 94 196" fill="none" stroke="#E879F9" stroke-width="11" stroke-linecap="round"/>
  <path d="M 116 148 Q 112 178 116 198" fill="none" stroke="#D946EF" stroke-width="11" stroke-linecap="round"/>
  <path d="M 126 148 Q 130 178 136 196" fill="none" stroke="#E879F9" stroke-width="11" stroke-linecap="round"/>
  <path d="M 136 146 Q 152 174 156 192" fill="none" stroke="#D946EF" stroke-width="11" stroke-linecap="round"/>
  <path d="M 146 142 Q 174 162 176 184" fill="none" stroke="#E879F9" stroke-width="11" stroke-linecap="round"/>
  <path d="M 152 136 Q 188 142 194 166 Q 196 178 182 174" fill="none" stroke="#D946EF" stroke-width="11" stroke-linecap="round"/>
  <ellipse cx="120" cy="102" rx="46" ry="44" fill="#E879F9" stroke="#A21CAF" stroke-width="3"/>
  <circle cx="103" cy="102" r="7" fill="#1E293B"/>
  <circle cx="137" cy="102" r="7" fill="#1E293B"/>
  <circle cx="101" cy="99" r="2.5" fill="#FFFFFF"/>
  <circle cx="135" cy="99" r="2.5" fill="#FFFFFF"/>
  <path d="M 108 120 Q 120 130 132 120" fill="none" stroke="#701A75" stroke-width="3" stroke-linecap="round"/>
  <circle cx="182" cy="68" r="6" fill="#BAE6FD"/>
  <circle cx="194" cy="52" r="4" fill="#BAE6FD"/>`;
    }
    case 'crab_shrimp': {
      return `  <path d="M 76 112 Q 52 88 64 68 Q 76 78 72 90 Q 86 80 86 68 Q 98 84 84 108" fill="#EF4444" stroke="#B91C1C" stroke-width="2.5"/>
  <path d="M 164 112 Q 188 88 176 68 Q 164 78 168 90 Q 154 80 154 68 Q 142 84 156 108" fill="#EF4444" stroke="#B91C1C" stroke-width="2.5"/>
  <path d="M 72 134 L 46 146 M 74 146 L 48 164 M 168 134 L 194 146 M 166 146 L 192 164" stroke="#DC2626" stroke-width="5" stroke-linecap="round"/>
  <ellipse cx="120" cy="136" rx="48" ry="32" fill="#EF4444" stroke="#B91C1C" stroke-width="3"/>
  <circle cx="104" cy="102" r="8" fill="#FFFFFF" stroke="#B91C1C" stroke-width="2.5"/>
  <circle cx="136" cy="102" r="8" fill="#FFFFFF" stroke="#B91C1C" stroke-width="2.5"/>
  <circle cx="104" cy="102" r="4" fill="#1E293B"/>
  <circle cx="136" cy="102" r="4" fill="#1E293B"/>
  <path d="M 106 142 Q 120 152 134 142" fill="none" stroke="#FEE2E2" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'shell_coral': {
      return `  <path d="M 60 152 Q 62 76 120 72 Q 178 76 180 152 Q 150 170 120 170 Q 90 170 60 152 Z" fill="#FDBA74" stroke="#C2410C" stroke-width="3"/>
  <path d="M 120 170 L 82 96 M 120 170 L 106 82 M 120 170 L 134 82 M 120 170 L 158 96" stroke="#EA580C" stroke-width="2.5" stroke-linecap="round"/>
  <rect x="98" y="166" width="44" height="14" rx="6" fill="#FED7AA" stroke="#C2410C" stroke-width="2.5"/>`;
    }
    case 'peacock': {
      return `  <ellipse cx="120" cy="112" rx="68" ry="54" fill="#10B981" stroke="#047857" stroke-width="3"/>
  <circle cx="78" cy="102" r="8" fill="#FBBF24"/><circle cx="78" cy="102" r="4" fill="#1D4ED8"/>
  <circle cx="102" cy="76" r="8" fill="#FBBF24"/><circle cx="102" cy="76" r="4" fill="#1D4ED8"/>
  <circle cx="138" cy="76" r="8" fill="#FBBF24"/><circle cx="138" cy="76" r="4" fill="#1D4ED8"/>
  <circle cx="162" cy="102" r="8" fill="#FBBF24"/><circle cx="162" cy="102" r="4" fill="#1D4ED8"/>
  <ellipse cx="120" cy="144" rx="22" ry="30" fill="#2563EB" stroke="#1E3A8A" stroke-width="2.5"/>
  <circle cx="120" cy="104" r="16" fill="#2563EB" stroke="#1E3A8A" stroke-width="2.5"/>
  <polygon points="120,108 134,113 120,118" fill="#F59E0B"/>
  <circle cx="116" cy="101" r="3" fill="#FFFFFF"/>`;
    }
    case 'bird': {
      const plumage = ['#38BDF8', '#FB7185', '#4ADE80', '#FBBF24'][variant % 4];
      return `  <polygon points="62,138 38,122 46,148" fill="${plumage}" stroke="#334155" stroke-width="2.5"/>
  <ellipse cx="114" cy="134" rx="46" ry="34" fill="${plumage}" stroke="#334155" stroke-width="3"/>
  <ellipse cx="122" cy="144" rx="28" ry="20" fill="#FEF9C3"/>
  <circle cx="146" cy="96" r="26" fill="${plumage}" stroke="#334155" stroke-width="3"/>
  <polygon points="170,92 192,98 170,105" fill="#F59E0B"/>
  <circle cx="152" cy="92" r="5" fill="#0F172A"/>
  <circle cx="150" cy="90" r="1.8" fill="#FFFFFF"/>
  <path d="M 88 128 Q 114 112 132 132 Q 110 150 88 128 Z" fill="#0284C7" opacity="0.65"/>
  <line x1="108" y1="168" x2="104" y2="190" stroke="#D97706" stroke-width="3.5" stroke-linecap="round"/>
  <line x1="128" y1="168" x2="132" y2="190" stroke="#D97706" stroke-width="3.5" stroke-linecap="round"/>`;
    }
    case 'butterfly': {
      return `  <ellipse cx="84" cy="98" rx="36" ry="28" transform="rotate(-18 84 98)" fill="#F472B6" stroke="#9D174D" stroke-width="3"/>
  <ellipse cx="156" cy="98" rx="36" ry="28" transform="rotate(18 156 98)" fill="#F472B6" stroke="#9D174D" stroke-width="3"/>
  <ellipse cx="90" cy="142" rx="26" ry="22" transform="rotate(15 90 142)" fill="#FBBF24" stroke="#B45309" stroke-width="3"/>
  <ellipse cx="150" cy="142" rx="26" ry="22" transform="rotate(-15 150 142)" fill="#FBBF24" stroke="#B45309" stroke-width="3"/>
  <circle cx="80" cy="96" r="9" fill="#FEF08A"/>
  <circle cx="160" cy="96" r="9" fill="#FEF08A"/>
  <rect x="113" y="82" width="14" height="78" rx="7" fill="#334155"/>
  <path d="M 116 82 Q 104 60 94 64 M 124 82 Q 136 60 146 64" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'bee': {
      return `  <ellipse cx="104" cy="86" rx="22" ry="30" transform="rotate(-24 104 86)" fill="#E0F2FE" stroke="#38BDF8" stroke-width="2.5"/>
  <ellipse cx="136" cy="86" rx="22" ry="30" transform="rotate(24 136 86)" fill="#E0F2FE" stroke="#38BDF8" stroke-width="2.5"/>
  <ellipse cx="120" cy="132" rx="48" ry="34" fill="#FACC15" stroke="#854D0E" stroke-width="3"/>
  <path d="M 104 100 L 104 164 M 126 98 L 126 166 M 146 106 L 146 158" stroke="#1E293B" stroke-width="10"/>
  <circle cx="86" cy="124" r="5.5" fill="#1E293B"/>
  <polygon points="168,128 184,132 168,136" fill="#1E293B"/>`;
    }
    default: {
      // Friendly ladybug / insect
      return `  <circle cx="120" cy="132" r="46" fill="#EF4444" stroke="#7F1D1D" stroke-width="3"/>
  <path d="M 120 86 L 120 178" stroke="#1E293B" stroke-width="4"/>
  <path d="M 90 96 Q 120 68 150 96 Z" fill="#1E293B"/>
  <circle cx="98" cy="122" r="7" fill="#1E293B"/>
  <circle cx="142" cy="122" r="7" fill="#1E293B"/>
  <circle cx="102" cy="150" r="6" fill="#1E293B"/>
  <circle cx="138" cy="150" r="6" fill="#1E293B"/>
  <path d="M 108 76 Q 96 58 86 62 M 132 76 Q 144 58 154 62" fill="none" stroke="#1E293B" stroke-width="3" stroke-linecap="round"/>`;
    }
  }
}

function renderVehicleOrFoodArchetype(arch: SubjectArchetype, variant: number): string {
  switch (arch) {
    case 'car': {
      const paint = ['#EF4444', '#3B82F6', '#F59E0B'][variant % 3];
      return `  <path d="M 66 130 L 84 92 L 154 92 L 176 130 Z" fill="${paint}" stroke="#1E293B" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="88,98 116,98 116,126 76,126" fill="#BAE6FD"/>
  <polygon points="124,98 150,98 164,126 124,126" fill="#BAE6FD"/>
  <rect x="44" y="126" width="152" height="38" rx="14" fill="${paint}" stroke="#1E293B" stroke-width="3"/>
  <circle cx="188" cy="140" r="6" fill="#FDE047"/>
  <circle cx="82" cy="166" r="20" fill="#1E293B"/>
  <circle cx="82" cy="166" r="9" fill="#CBD5E1"/>
  <circle cx="158" cy="166" r="20" fill="#1E293B"/>
  <circle cx="158" cy="166" r="9" fill="#CBD5E1"/>`;
    }
    case 'bus': {
      return `  <rect x="36" y="88" width="168" height="76" rx="14" fill="#FBBF24" stroke="#92400E" stroke-width="3"/>
  <rect x="48" y="100" width="28" height="26" rx="5" fill="#BAE6FD"/>
  <rect x="84" y="100" width="28" height="26" rx="5" fill="#BAE6FD"/>
  <rect x="120" y="100" width="28" height="26" rx="5" fill="#BAE6FD"/>
  <rect x="156" y="100" width="36" height="32" rx="6" fill="#E0F2FE"/>
  <line x1="38" y1="138" x2="202" y2="138" stroke="#D97706" stroke-width="4"/>
  <circle cx="74" cy="166" r="18" fill="#1E293B"/><circle cx="74" cy="166" r="8" fill="#CBD5E1"/>
  <circle cx="166" cy="166" r="18" fill="#1E293B"/><circle cx="166" cy="166" r="8" fill="#CBD5E1"/>`;
    }
    case 'truck': {
      return `  <rect x="38" y="88" width="104" height="68" rx="10" fill="#3B82F6" stroke="#1E3A8A" stroke-width="3"/>
  <path d="M 142 104 L 182 104 L 198 128 L 198 156 L 142 156 Z" fill="#EF4444" stroke="#7F1D1D" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="150,112 178,112 190,130 150,130" fill="#BAE6FD"/>
  <circle cx="76" cy="164" r="18" fill="#1E293B"/><circle cx="76" cy="164" r="8" fill="#CBD5E1"/>
  <circle cx="168" cy="164" r="18" fill="#1E293B"/><circle cx="168" cy="164" r="8" fill="#CBD5E1"/>`;
    }
    case 'train': {
      return `  <line x1="30" y1="180" x2="210" y2="180" stroke="#64748B" stroke-width="5" stroke-linecap="round"/>
  <rect x="62" y="72" width="18" height="24" rx="4" fill="#334155"/>
  <circle cx="72" cy="56" r="9" fill="#E2E8F0"/>
  <circle cx="90" cy="46" r="12" fill="#E2E8F0"/>
  <rect x="48" y="92" width="144" height="68" rx="12" fill="#0EA5E9" stroke="#0369A1" stroke-width="3"/>
  <rect x="64" y="106" width="30" height="24" rx="5" fill="#E0F2FE"/>
  <rect x="106" y="106" width="30" height="24" rx="5" fill="#E0F2FE"/>
  <rect x="148" y="106" width="30" height="24" rx="5" fill="#FEF08A"/>
  <circle cx="78" cy="164" r="15" fill="#1E293B"/><circle cx="120" cy="164" r="15" fill="#1E293B"/><circle cx="162" cy="164" r="15" fill="#1E293B"/>`;
    }
    case 'bicycle': {
      return `  <circle cx="74" cy="152" r="28" fill="none" stroke="#1E293B" stroke-width="6"/>
  <circle cx="166" cy="152" r="28" fill="none" stroke="#1E293B" stroke-width="6"/>
  <circle cx="74" cy="152" r="6" fill="#EF4444"/>
  <circle cx="166" cy="152" r="6" fill="#EF4444"/>
  <path d="M 74 152 L 114 152 L 142 110 L 96 110 Z" fill="none" stroke="#EF4444" stroke-width="6" stroke-linejoin="round"/>
  <path d="M 166 152 L 142 110 L 136 92 L 154 92" fill="none" stroke="#334155" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="96" y1="110" x2="90" y2="96" stroke="#334155" stroke-width="5" stroke-linecap="round"/>
  <rect x="80" y="90" width="22" height="8" rx="4" fill="#1E293B"/>`;
    }
    case 'boat': {
      return `  <line x1="120" y1="54" x2="120" y2="146" stroke="#78350F" stroke-width="5" stroke-linecap="round"/>
  <polygon points="124,58 178,136 124,136" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <polygon points="116,72 72,136 116,136" fill="#FDE047" stroke="#CA8A04" stroke-width="2.5"/>
  <polygon points="120,52 142,60 120,66" fill="#EF4444"/>
  <path d="M 52 144 L 188 144 L 166 176 L 74 176 Z" fill="#D97706" stroke="#78350F" stroke-width="3" stroke-linejoin="round"/>`;
    }
    case 'airplane': {
      return `  <polygon points="98,120 132,68 150,68 134,120" fill="#3B82F6" stroke="#1D4ED8" stroke-width="2.5"/>
  <path d="M 46 124 Q 46 106 78 106 L 168 106 Q 202 106 202 124 Q 202 140 168 140 L 66 140 Z" fill="#FFFFFF" stroke="#2563EB" stroke-width="3"/>
  <polygon points="48,112 36,84 56,84 72,110" fill="#EF4444" stroke="#B91C1C" stroke-width="2.5"/>
  <polygon points="104,130 136,174 154,174 138,130" fill="#3B82F6" stroke="#1D4ED8" stroke-width="2.5"/>
  <circle cx="96" cy="122" r="5" fill="#38BDF8"/><circle cx="116" cy="122" r="5" fill="#38BDF8"/><circle cx="136" cy="122" r="5" fill="#38BDF8"/>`;
    }
    case 'wheel': {
      return `  <circle cx="120" cy="124" r="58" fill="#1E293B"/>
  <circle cx="120" cy="124" r="38" fill="#E2E8F0" stroke="#64748B" stroke-width="3"/>
  <line x1="120" y1="86" x2="120" y2="162" stroke="#64748B" stroke-width="5"/>
  <line x1="82" y1="124" x2="158" y2="124" stroke="#64748B" stroke-width="5"/>
  <line x1="94" y1="98" x2="146" y2="150" stroke="#64748B" stroke-width="5"/>
  <line x1="146" y1="98" x2="94" y2="150" stroke="#64748B" stroke-width="5"/>
  <circle cx="120" cy="124" r="12" fill="#F59E0B" stroke="#1E293B" stroke-width="3"/>`;
    }
    case 'apple': {
      const fruitFill = ['#EF4444', '#FB7185', '#A3E635'][variant % 3];
      return `  <path d="M 120 82 Q 124 60 132 54" fill="none" stroke="#78350F" stroke-width="6" stroke-linecap="round"/>
  <path d="M 126 68 Q 152 52 160 72 Q 140 84 126 68 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>
  <path d="M 120 84 C 92 72 64 96 68 134 C 72 168 98 184 120 176 C 142 184 168 168 172 134 C 176 96 148 72 120 84 Z" fill="${fruitFill}" stroke="#991B1B" stroke-width="3"/>
  <path d="M 88 104 Q 80 124 86 144" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" opacity="0.55"/>`;
    }
    case 'banana': {
      return `  <path d="M 72 86 C 84 152 138 176 184 140 C 154 152 108 134 92 80 Z" fill="#FDE047" stroke="#CA8A04" stroke-width="3" stroke-linejoin="round"/>
  <path d="M 62 98 C 76 164 134 188 182 156 C 148 168 98 148 82 92 Z" fill="#FACC15" stroke="#CA8A04" stroke-width="3" stroke-linejoin="round"/>
  <rect x="64" y="74" width="24" height="14" rx="4" transform="rotate(-18 76 81)" fill="#854D0E"/>`;
    }
    case 'citrus': {
      return `  <path d="M 124 68 Q 148 52 158 70 Q 138 82 124 68 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>
  <circle cx="120" cy="128" r="52" fill="#FB923C" stroke="#C2410C" stroke-width="3"/>
  <circle cx="120" cy="76" r="5" fill="#15803D"/>
  <circle cx="96" cy="112" r="3" fill="#FDBA74"/><circle cx="106" cy="128" r="3" fill="#FDBA74"/><circle cx="92" cy="138" r="3" fill="#FDBA74"/>`;
    }
    case 'watermelon': {
      return `  <path d="M 52 112 A 68 68 0 0 0 188 112 Z" fill="#16A34A" stroke="#14532D" stroke-width="3"/>
  <path d="M 62 112 A 58 58 0 0 0 178 112 Z" fill="#F43F5E"/>
  <circle cx="96" cy="132" r="3.5" fill="#1E293B"/>
  <circle cx="120" cy="142" r="3.5" fill="#1E293B"/>
  <circle cx="144" cy="132" r="3.5" fill="#1E293B"/>
  <circle cx="108" cy="152" r="3.5" fill="#1E293B"/>
  <circle cx="132" cy="152" r="3.5" fill="#1E293B"/>`;
    }
    case 'tropical_fruit': {
      return `  <path d="M 120 82 L 104 52 L 120 64 L 136 52 Z" fill="#16A34A"/>
  <ellipse cx="120" cy="132" rx="44" ry="50" fill="#FBBF24" stroke="#B45309" stroke-width="3"/>
  <path d="M 90 104 L 150 160 M 84 128 L 134 176 M 106 88 L 156 136 M 150 104 L 90 160 M 156 128 L 106 176" stroke="#D97706" stroke-width="2.5"/>`;
    }
    case 'bread': {
      return `  <ellipse cx="120" cy="130" rx="68" ry="34" transform="rotate(-16 120 130)" fill="#F59E0B" stroke="#92400E" stroke-width="3"/>
  <path d="M 86 122 Q 96 106 106 118 M 112 114 Q 122 98 132 110 M 138 106 Q 148 90 158 102" fill="none" stroke="#FEF3C7" stroke-width="5" stroke-linecap="round"/>`;
    }
    case 'steamed_bun': {
      return `  <ellipse cx="120" cy="162" rx="64" ry="16" fill="#FDBA74" stroke="#C2410C" stroke-width="2.5"/>
  <path d="M 68 156 Q 68 96 120 88 Q 172 96 172 156 Z" fill="#FFFBEB" stroke="#D6D3D1" stroke-width="3"/>
  <path d="M 120 88 L 108 108 M 120 88 L 120 110 M 120 88 L 132 108" stroke="#D6D3D1" stroke-width="3" stroke-linecap="round"/>
  <path d="M 102 72 Q 96 60 104 50 M 138 72 Q 132 60 140 50" fill="none" stroke="#94A3B8" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'banh_chung': {
      return `  <rect x="68" y="78" width="104" height="104" rx="12" fill="#22C55E" stroke="#14532D" stroke-width="3"/>
  <line x1="98" y1="78" x2="98" y2="182" stroke="#FEF08A" stroke-width="4"/>
  <line x1="142" y1="78" x2="142" y2="182" stroke="#FEF08A" stroke-width="4"/>
  <line x1="68" y1="110" x2="172" y2="110" stroke="#FEF08A" stroke-width="4"/>
  <line x1="68" y1="150" x2="172" y2="150" stroke="#FEF08A" stroke-width="4"/>`;
    }
    case 'rice_bowl': {
      return `  <line x1="104" y1="98" x2="184" y2="66" stroke="#92400E" stroke-width="5" stroke-linecap="round"/>
  <line x1="112" y1="108" x2="190" y2="80" stroke="#92400E" stroke-width="5" stroke-linecap="round"/>
  <path d="M 68 124 Q 120 76 172 124 Z" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="3"/>
  <path d="M 56 124 L 184 124 Q 178 176 120 178 Q 62 176 56 124 Z" fill="#3B82F6" stroke="#1D4ED8" stroke-width="3"/>
  <rect x="96" y="176" width="48" height="10" rx="4" fill="#1D4ED8"/>`;
    }
    case 'noodle_soup': {
      return `  <path d="M 96 74 Q 90 60 98 48 M 120 70 Q 114 56 122 44 M 144 74 Q 138 60 146 48" fill="none" stroke="#94A3B8" stroke-width="3" stroke-linecap="round"/>
  <ellipse cx="120" cy="122" rx="64" ry="20" fill="#FEF3C7" stroke="#D97706" stroke-width="3"/>
  <path d="M 78 122 Q 100 112 120 122 T 162 122" fill="none" stroke="#F59E0B" stroke-width="4" stroke-linecap="round"/>
  <circle cx="98" cy="118" r="7" fill="#22C55E"/>
  <circle cx="144" cy="120" r="8" fill="#FB923C"/>
  <path d="M 56 122 Q 62 178 120 180 Q 178 178 184 122 Z" fill="#EF4444" stroke="#B91C1C" stroke-width="3"/>`;
    }
    case 'milk': {
      return `  <path d="M 134 94 L 150 54 L 168 58" fill="none" stroke="#EF4444" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <polygon points="82,78 158,78 148,182 92,182" fill="#E0F2FE" stroke="#0284C7" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="86,104 154,104 146,178 94,178" fill="#FFFFFF"/>
  <path d="M 86 104 Q 104 98 120 104 T 154 104" fill="none" stroke="#BAE6FD" stroke-width="3"/>`;
    }
    case 'cup_drink': {
      return `  <path d="M 158 104 Q 186 104 186 128 Q 186 152 156 152" fill="none" stroke="#0284C7" stroke-width="8" stroke-linecap="round"/>
  <rect x="74" y="88" width="84" height="88" rx="14" fill="#38BDF8" stroke="#0284C7" stroke-width="3"/>
  <rect x="82" y="104" width="68" height="64" rx="8" fill="#BAE6FD"/>
  <circle cx="80" cy="88" r="14" fill="#FACC15" stroke="#CA8A04" stroke-width="2.5"/>`;
    }
    case 'egg': {
      return `  <path d="M 120 68 C 88 68 74 114 78 148 C 82 176 100 186 120 186 C 140 186 158 176 162 148 C 166 114 152 68 120 68 Z" fill="#FEF3C7" stroke="#D97706" stroke-width="3"/>
  <circle cx="120" cy="136" r="22" fill="#F59E0B"/>
  <circle cx="113" cy="129" r="5" fill="#FEF9C3"/>`;
    }
    case 'corn': {
      return `  <ellipse cx="120" cy="118" rx="28" ry="52" fill="#FACC15" stroke="#CA8A04" stroke-width="3"/>
  <line x1="108" y1="74" x2="108" y2="160" stroke="#EAB308" stroke-width="2.5"/>
  <line x1="120" y1="68" x2="120" y2="164" stroke="#EAB308" stroke-width="2.5"/>
  <line x1="132" y1="74" x2="132" y2="160" stroke="#EAB308" stroke-width="2.5"/>
  <path d="M 120 176 Q 76 158 76 108 Q 98 134 120 170 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>
  <path d="M 120 176 Q 164 158 164 108 Q 142 134 120 170 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>`;
    }
    case 'carrot': {
      return `  <path d="M 120 74 L 102 48 M 120 74 L 120 44 M 120 74 L 138 48" stroke="#16A34A" stroke-width="6" stroke-linecap="round"/>
  <path d="M 92 78 Q 120 70 148 78 L 124 184 Q 120 192 116 184 Z" fill="#F97316" stroke="#C2410C" stroke-width="3"/>
  <line x1="104" y1="104" x2="124" y2="104" stroke="#C2410C" stroke-width="3" stroke-linecap="round"/>
  <line x1="116" y1="128" x2="134" y2="128" stroke="#C2410C" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'potato_root': {
      return `  <path d="M 74 114 C 70 86 104 72 136 80 C 168 88 180 118 168 148 C 156 176 114 182 88 166 C 68 154 76 134 74 114 Z" fill="#D9A05B" stroke="#854D0E" stroke-width="3"/>
  <circle cx="104" cy="112" r="3" fill="#78350F"/>
  <circle cx="142" cy="122" r="3" fill="#78350F"/>
  <circle cx="118" cy="148" r="3" fill="#78350F"/>`;
    }
    default: {
      // green_veg
      return `  <path d="M 120 156 C 84 148 68 106 94 74 C 118 92 126 122 120 156 Z" fill="#4ADE80" stroke="#15803D" stroke-width="3"/>
  <path d="M 120 156 C 156 148 172 106 146 74 C 122 92 114 122 120 156 Z" fill="#22C55E" stroke="#15803D" stroke-width="3"/>
  <path d="M 120 160 C 98 122 100 72 120 56 C 140 72 142 122 120 160 Z" fill="#86EFAC" stroke="#15803D" stroke-width="3"/>
  <rect x="106" y="152" width="28" height="28" rx="8" fill="#DCFCE7" stroke="#15803D" stroke-width="2.5"/>`;
    }
  }
}

function renderBodyClothingHomeArchetype(arch: SubjectArchetype, variant: number): string {
  switch (arch) {
    case 'hand': {
      return `  <rect x="88" y="106" width="64" height="68" rx="22" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>
  <rect x="70" y="114" width="22" height="36" rx="10" transform="rotate(-24 81 132)" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>
  <rect x="88" y="64" width="14" height="52" rx="7" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>
  <rect x="105" y="54" width="14" height="60" rx="7" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>
  <rect x="122" y="58" width="14" height="56" rx="7" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>
  <rect x="139" y="72" width="13" height="44" rx="6.5" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>`;
    }
    case 'finger': {
      return `  <rect x="92" y="114" width="58" height="62" rx="20" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>
  <rect x="104" y="54" width="18" height="72" rx="9" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>
  <circle cx="113" cy="52" r="14" fill="none" stroke="#F59E0B" stroke-width="3" stroke-dasharray="5 4"/>
  <rect x="124" y="98" width="14" height="28" rx="7" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <rect x="138" y="104" width="13" height="26" rx="6.5" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>`;
    }
    case 'arm': {
      return `  <path d="M 68 156 L 106 156 Q 134 156 144 128 L 156 86" fill="none" stroke="#FDBA74" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M 68 156 L 106 156 Q 134 156 144 128 L 156 86" fill="none" stroke="#9A3412" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="158" cy="78" r="16" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>`;
    }
    case 'foot': {
      return `  <path d="M 102 84 C 84 92 84 134 94 162 C 102 182 132 184 142 164 C 150 144 146 96 126 84 Z" fill="#FDBA74" stroke="#9A3412" stroke-width="3"/>
  <circle cx="92" cy="74" r="9" fill="#FDBA74" stroke="#9A3412" stroke-width="2.5"/>
  <circle cx="108" cy="68" r="7.5" fill="#FDBA74" stroke="#9A3412" stroke-width="2.5"/>
  <circle cx="122" cy="70" r="6.5" fill="#FDBA74" stroke="#9A3412" stroke-width="2.5"/>
  <circle cx="135" cy="75" r="5.5" fill="#FDBA74" stroke="#9A3412" stroke-width="2.5"/>
  <circle cx="146" cy="83" r="4.8" fill="#FDBA74" stroke="#9A3412" stroke-width="2.5"/>`;
    }
    case 'knee_leg': {
      return `  <path d="M 96 64 L 128 118 L 108 174" fill="none" stroke="#FDBA74" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="128" cy="118" r="18" fill="none" stroke="#FB923C" stroke-width="3" stroke-dasharray="5 4"/>
  <rect x="92" y="168" width="38" height="16" rx="8" fill="#3B82F6" stroke="#1D4ED8" stroke-width="2.5"/>`;
    }
    case 'eye': {
      return `  <path d="M 52 94 Q 84 76 112 92 M 128 92 Q 156 76 188 94" fill="none" stroke="#475569" stroke-width="5" stroke-linecap="round"/>
  <ellipse cx="82" cy="122" rx="32" ry="22" fill="#FFFFFF" stroke="#1E293B" stroke-width="3"/>
  <ellipse cx="158" cy="122" rx="32" ry="22" fill="#FFFFFF" stroke="#1E293B" stroke-width="3"/>
  <circle cx="82" cy="122" r="13" fill="#2563EB"/><circle cx="82" cy="122" r="7" fill="#0F172A"/><circle cx="78" cy="118" r="3" fill="#FFFFFF"/>
  <circle cx="158" cy="122" r="13" fill="#2563EB"/><circle cx="158" cy="122" r="7" fill="#0F172A"/><circle cx="154" cy="118" r="3" fill="#FFFFFF"/>`;
    }
    case 'nose': {
      return `  <path d="M 118 68 L 104 132 Q 92 146 106 154 Q 120 160 134 154 Q 148 146 134 132" fill="#FDBA74" stroke="#9A3412" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="110" cy="146" r="4" fill="#7C2D12"/>
  <circle cx="130" cy="146" r="4" fill="#7C2D12"/>`;
    }
    case 'mouth_lips': {
      return `  <path d="M 64 124 Q 96 98 120 112 Q 144 98 176 124 Q 146 160 120 160 Q 94 160 64 124 Z" fill="#FB7185" stroke="#9F1239" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M 68 124 Q 120 136 172 124" fill="none" stroke="#881337" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'teeth': {
      return `  <path d="M 58 118 Q 120 96 182 118 Q 168 166 120 166 Q 72 166 58 118 Z" fill="#FB7185" stroke="#9F1239" stroke-width="3.5"/>
  <path d="M 74 118 L 166 118 Q 160 146 120 146 Q 80 146 74 118 Z" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
  <line x1="98" y1="118" x2="98" y2="143" stroke="#CBD5E1" stroke-width="2"/>
  <line x1="120" y1="118" x2="120" y2="146" stroke="#CBD5E1" stroke-width="2"/>
  <line x1="142" y1="118" x2="142" y2="143" stroke="#CBD5E1" stroke-width="2"/>`;
    }
    case 'smile': {
      return `  <circle cx="120" cy="120" r="56" fill="#FDE68A" stroke="#D97706" stroke-width="3"/>
  <path d="M 90 104 Q 98 94 106 104 M 134 104 Q 142 94 150 104" fill="none" stroke="#78350F" stroke-width="4" stroke-linecap="round"/>
  <circle cx="84" cy="122" r="9" fill="#FCA5A5"/>
  <circle cx="156" cy="122" r="9" fill="#FCA5A5"/>
  <path d="M 90 128 Q 120 156 150 128 Z" fill="#FFFFFF" stroke="#78350F" stroke-width="3" stroke-linejoin="round"/>`;
    }
    case 'ear': {
      return `  <path d="M 96 76 C 138 56 164 88 156 128 C 150 158 122 178 102 164 C 92 156 96 142 104 142" fill="#FDBA74" stroke="#9A3412" stroke-width="4" stroke-linecap="round"/>
  <path d="M 108 96 C 132 88 142 108 134 128 C 128 142 114 144 110 134" fill="none" stroke="#C2410C" stroke-width="3.5" stroke-linecap="round"/>`;
    }
    case 'hair': {
      return `  <circle cx="120" cy="128" r="40" fill="#FED7AA" stroke="#9A3412" stroke-width="3"/>
  <path d="M 68 136 C 64 84 88 58 120 58 C 152 58 176 84 172 136 C 162 110 154 96 140 92 C 126 88 106 94 86 104 Z" fill="#292524" stroke="#0F172A" stroke-width="2.5"/>
  <circle cx="106" cy="126" r="4.5" fill="#1E293B"/>
  <circle cx="134" cy="126" r="4.5" fill="#1E293B"/>
  <path d="M 110 142 Q 120 150 130 142" fill="none" stroke="#9A3412" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'face': {
      return `  <circle cx="76" cy="124" r="10" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <circle cx="164" cy="124" r="10" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <circle cx="120" cy="122" r="46" fill="#FED7AA" stroke="#9A3412" stroke-width="3"/>
  <path d="M 76 108 Q 92 68 124 72 Q 154 74 164 108 Q 138 92 114 96 Q 94 100 76 108 Z" fill="#451A03"/>
  <circle cx="103" cy="120" r="5" fill="#1E293B"/>
  <circle cx="137" cy="120" r="5" fill="#1E293B"/>
  <circle cx="92" cy="134" r="7" fill="#FDA4AF"/>
  <circle cx="148" cy="134" r="7" fill="#FDA4AF"/>
  <path d="M 108 140 Q 120 150 132 140" fill="none" stroke="#9A3412" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'family': {
      return `  <path d="M 120 52 C 110 40 94 46 96 60 C 98 72 120 84 120 84 C 120 84 142 72 144 60 C 146 46 130 40 120 52 Z" fill="#F43F5E"/>
  <circle cx="72" cy="100" r="18" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <path d="M 56 96 Q 72 76 88 96 Z" fill="#334155"/>
  <path d="M 50 176 L 56 122 Q 72 116 88 122 L 94 176 Z" fill="#3B82F6" stroke="#1D4ED8" stroke-width="2.5"/>
  <circle cx="168" cy="102" r="17" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <path d="M 150 102 Q 168 78 186 104" fill="#451A03"/>
  <path d="M 146 176 L 154 124 Q 168 118 182 124 L 192 176 Z" fill="#EC4899" stroke="#BE185D" stroke-width="2.5"/>
  <circle cx="120" cy="124" r="14" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <path d="M 104 176 L 108 142 Q 120 138 132 142 L 136 176 Z" fill="#FBBF24" stroke="#B45309" stroke-width="2.5"/>
  <path d="M 88 142 L 108 150 M 132 150 L 152 142" stroke="#9A3412" stroke-width="4" stroke-linecap="round"/>`;
    }
    case 'friends_people': {
      return `  <circle cx="88" cy="102" r="20" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <path d="M 70 98 Q 88 76 106 98 Z" fill="#451A03"/>
  <path d="M 66 174 L 72 126 Q 88 120 104 126 L 110 174 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>
  <circle cx="152" cy="102" r="20" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <path d="M 134 98 Q 152 76 170 98 Z" fill="#451A03"/>
  <path d="M 130 174 L 136 126 Q 152 120 168 126 L 174 174 Z" fill="#F97316" stroke="#C2410C" stroke-width="2.5"/>
  <path d="M 104 140 Q 120 150 136 140" fill="none" stroke="#9A3412" stroke-width="4" stroke-linecap="round"/>`;
    }
    case 'coat': {
      const cloth = ['#3B82F6', '#EF4444', '#10B981'][variant % 3];
      return `  <path d="M 86 72 L 50 112 L 66 130 L 86 108 L 86 176 L 154 176 L 154 108 L 174 130 L 190 112 L 154 72 L 136 72 Q 120 88 104 72 Z" fill="${cloth}" stroke="#1E293B" stroke-width="3" stroke-linejoin="round"/>
  <line x1="120" y1="84" x2="120" y2="176" stroke="#FFFFFF" stroke-width="3"/>
  <circle cx="128" cy="108" r="3.5" fill="#FDE047"/>
  <circle cx="128" cy="132" r="3.5" fill="#FDE047"/>
  <circle cx="128" cy="156" r="3.5" fill="#FDE047"/>`;
    }
    case 'pants': {
      return `  <path d="M 78 68 L 162 68 L 170 178 L 132 178 L 120 118 L 108 178 L 70 178 Z" fill="#2563EB" stroke="#1E3A8A" stroke-width="3" stroke-linejoin="round"/>
  <rect x="78" y="68" width="84" height="14" fill="#1D4ED8"/>
  <circle cx="120" cy="75" r="3.5" fill="#FBBF24"/>`;
    }
    case 'dress': {
      return `  <path d="M 96 68 L 144 68 L 150 104 L 182 176 L 58 176 L 90 104 Z" fill="#EC4899" stroke="#9D174D" stroke-width="3" stroke-linejoin="round"/>
  <rect x="90" y="100" width="60" height="10" rx="5" fill="#FDE047"/>
  <circle cx="96" cy="148" r="7" fill="#FCE7F3"/>
  <circle cx="124" cy="158" r="7" fill="#FCE7F3"/>
  <circle cx="148" cy="144" r="7" fill="#FCE7F3"/>`;
    }
    case 'hat': {
      return `  <ellipse cx="120" cy="146" rx="74" ry="18" fill="#FBBF24" stroke="#B45309" stroke-width="3"/>
  <path d="M 74 142 Q 76 80 120 80 Q 164 80 166 142 Z" fill="#FCD34D" stroke="#B45309" stroke-width="3"/>
  <rect x="75" y="128" width="90" height="12" rx="4" fill="#EF4444"/>`;
    }
    case 'shoes': {
      return `  <path d="M 48 142 L 62 106 L 90 106 L 98 128 L 124 136 Q 132 140 130 154 L 48 154 Z" fill="#EF4444" stroke="#7F1D1D" stroke-width="3" stroke-linejoin="round"/>
  <rect x="48" y="150" width="82" height="10" rx="4" fill="#FFFFFF" stroke="#64748B" stroke-width="2"/>
  <path d="M 118 154 L 132 118 L 160 118 L 168 140 L 194 148 Q 202 152 200 166 L 118 166 Z" fill="#3B82F6" stroke="#1E3A8A" stroke-width="3" stroke-linejoin="round"/>
  <rect x="118" y="162" width="82" height="10" rx="4" fill="#FFFFFF" stroke="#64748B" stroke-width="2"/>`;
    }
    case 'table': {
      return `  <polygon points="48,108 74,84 166,84 192,108" fill="#F59E0B" stroke="#78350F" stroke-width="3" stroke-linejoin="round"/>
  <rect x="48" y="108" width="144" height="14" rx="4" fill="#D97706" stroke="#78350F" stroke-width="3"/>
  <rect x="62" y="122" width="12" height="58" rx="4" fill="#92400E"/>
  <rect x="166" y="122" width="12" height="58" rx="4" fill="#92400E"/>
  <rect x="82" y="122" width="10" height="44" rx="3" fill="#B45309"/>
  <rect x="148" y="122" width="10" height="44" rx="3" fill="#B45309"/>`;
    }
    case 'chair': {
      return `  <rect x="82" y="58" width="76" height="62" rx="10" fill="#F59E0B" stroke="#78350F" stroke-width="3"/>
  <rect x="94" y="72" width="52" height="14" rx="4" fill="#FEF3C7"/>
  <rect x="74" y="120" width="92" height="16" rx="6" fill="#D97706" stroke="#78350F" stroke-width="3"/>
  <rect x="82" y="136" width="12" height="48" rx="4" fill="#78350F"/>
  <rect x="146" y="136" width="12" height="48" rx="4" fill="#78350F"/>`;
    }
    case 'bed': {
      return `  <rect x="44" y="84" width="18" height="92" rx="6" fill="#92400E"/>
  <rect x="178" y="114" width="18" height="62" rx="6" fill="#92400E"/>
  <rect x="62" y="116" width="42" height="20" rx="10" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2.5"/>
  <rect x="58" y="132" width="124" height="28" rx="8" fill="#60A5FA" stroke="#1D4ED8" stroke-width="3"/>
  <rect x="102" y="128" width="80" height="32" rx="10" fill="#F472B6" stroke="#BE185D" stroke-width="2.5"/>`;
    }
    case 'pillow': {
      return `  <path d="M 58 92 Q 120 102 182 92 Q 172 128 182 164 Q 120 154 58 164 Q 68 128 58 92 Z" fill="#E0F2FE" stroke="#0284C7" stroke-width="3" stroke-linejoin="round"/>
  <circle cx="98" cy="128" r="6" fill="#BAE6FD"/>
  <circle cx="120" cy="128" r="6" fill="#BAE6FD"/>
  <circle cx="142" cy="128" r="6" fill="#BAE6FD"/>`;
    }
    case 'house': {
      return `  <rect x="148" y="64" width="18" height="32" rx="3" fill="#B45309"/>
  <polygon points="48,112 120,56 192,112" fill="#EF4444" stroke="#991B1B" stroke-width="3" stroke-linejoin="round"/>
  <rect x="66" y="112" width="108" height="72" rx="6" fill="#FEF3C7" stroke="#B45309" stroke-width="3"/>
  <rect x="106" y="138" width="28" height="46" rx="4" fill="#92400E"/>
  <circle cx="128" cy="162" r="3" fill="#FBBF24"/>
  <rect x="78" y="126" width="20" height="20" rx="3" fill="#BAE6FD" stroke="#0284C7" stroke-width="2"/>
  <rect x="142" y="126" width="20" height="20" rx="3" fill="#BAE6FD" stroke="#0284C7" stroke-width="2"/>`;
    }
    case 'window': {
      return `  <rect x="64" y="64" width="112" height="112" rx="10" fill="#BAE6FD" stroke="#78350F" stroke-width="6"/>
  <line x1="120" y1="64" x2="120" y2="176" stroke="#78350F" stroke-width="5"/>
  <line x1="64" y1="120" x2="176" y2="120" stroke="#78350F" stroke-width="5"/>
  <circle cx="148" cy="92" r="11" fill="#FDE047"/>
  <path d="M 66 66 Q 86 112 72 172" fill="#F9A8D4" opacity="0.75"/>
  <path d="M 174 66 Q 154 112 168 172" fill="#F9A8D4" opacity="0.75"/>`;
    }
    case 'gate_door': {
      return `  <rect x="52" y="84" width="20" height="96" rx="4" fill="#D97706" stroke="#78350F" stroke-width="3"/>
  <rect x="168" y="84" width="20" height="96" rx="4" fill="#D97706" stroke="#78350F" stroke-width="3"/>
  <path d="M 72 176 L 72 104 Q 120 72 168 104 L 168 176 Z" fill="#93C5FD" stroke="#1E3A8A" stroke-width="3"/>
  <line x1="120" y1="88" x2="120" y2="176" stroke="#1E3A8A" stroke-width="4"/>
  <circle cx="110" cy="136" r="4" fill="#FBBF24"/>
  <circle cx="130" cy="136" r="4" fill="#FBBF24"/>`;
    }
    case 'school': {
      return `  <line x1="120" y1="42" x2="120" y2="74" stroke="#475569" stroke-width="3"/>
  <rect x="120" y="42" width="26" height="16" rx="2" fill="#EF4444"/>
  <polygon points="133,46 135,51 140,51 136,54 137,58 133,55 129,58 130,54 126,51 131,51" fill="#FDE047"/>
  <polygon points="46,104 120,68 194,104" fill="#F97316" stroke="#9A3412" stroke-width="3" stroke-linejoin="round"/>
  <rect x="54" y="104" width="132" height="78" rx="6" fill="#FEF3C7" stroke="#B45309" stroke-width="3"/>
  <circle cx="120" cy="96" r="11" fill="#FFFFFF" stroke="#9A3412" stroke-width="2.5"/>
  <path d="M 120 90 L 120 96 L 125 96" fill="none" stroke="#1E293B" stroke-width="2"/>
  <rect x="104" y="142" width="32" height="40" rx="4" fill="#92400E"/>
  <rect x="68" y="120" width="22" height="22" rx="3" fill="#BAE6FD" stroke="#0284C7" stroke-width="2"/>
  <rect x="150" y="120" width="22" height="22" rx="3" fill="#BAE6FD" stroke="#0284C7" stroke-width="2"/>`;
    }
    case 'chalkboard': {
      return `  <rect x="44" y="70" width="152" height="104" rx="10" fill="#14532D" stroke="#92400E" stroke-width="8"/>
  <circle cx="84" cy="112" r="16" fill="none" stroke="#FEF9C3" stroke-width="3"/>
  <polygon points="122,128 138,96 154,128" fill="none" stroke="#BAE6FD" stroke-width="3" stroke-linejoin="round"/>
  <rect x="164" y="100" width="18" height="26" fill="none" stroke="#FBCFE8" stroke-width="3"/>
  <rect x="138" y="164" width="28" height="7" rx="3" fill="#FFFFFF"/>`;
    }
    case 'book': {
      return `  <path d="M 48 80 Q 84 70 120 84 Q 156 70 192 80 L 192 168 Q 156 158 120 172 Q 84 158 48 168 Z" fill="#FFFFFF" stroke="#2563EB" stroke-width="4" stroke-linejoin="round"/>
  <line x1="120" y1="84" x2="120" y2="172" stroke="#2563EB" stroke-width="3"/>
  <line x1="64" y1="102" x2="106" y2="106" stroke="#94A3B8" stroke-width="3" stroke-linecap="round"/>
  <line x1="64" y1="120" x2="106" y2="124" stroke="#94A3B8" stroke-width="3" stroke-linecap="round"/>
  <line x1="64" y1="138" x2="102" y2="142" stroke="#94A3B8" stroke-width="3" stroke-linecap="round"/>
  <circle cx="156" cy="116" r="16" fill="#FDE047" stroke="#CA8A04" stroke-width="2"/>
  <polygon points="132,82 144,80 144,114 138,108 132,114" fill="#EF4444"/>`;
    }
    case 'pen_pencil': {
      return `  <g transform="rotate(-35 120 124)">
    <rect x="64" y="108" width="96" height="28" rx="4" fill="#FBBF24" stroke="#92400E" stroke-width="3"/>
    <rect x="46" y="108" width="20" height="28" rx="6" fill="#F472B6" stroke="#9D174D" stroke-width="3"/>
    <polygon points="160,108 192,122 160,136" fill="#FDE68A" stroke="#92400E" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="180,117 192,122 180,127" fill="#1E293B"/>
  </g>`;
    }
    case 'scissors': {
      return `  <line x1="92" y1="146" x2="172" y2="66" stroke="#94A3B8" stroke-width="10" stroke-linecap="round"/>
  <line x1="148" y1="146" x2="68" y2="66" stroke="#CBD5E1" stroke-width="10" stroke-linecap="round"/>
  <circle cx="120" cy="116" r="5" fill="#475569"/>
  <circle cx="84" cy="158" r="20" fill="none" stroke="#EF4444" stroke-width="8"/>
  <circle cx="156" cy="158" r="20" fill="none" stroke="#EF4444" stroke-width="8"/>`;
    }
    case 'clock': {
      return `  <circle cx="120" cy="124" r="58" fill="#FFFFFF" stroke="#2563EB" stroke-width="7"/>
  <circle cx="120" cy="76" r="3.5" fill="#1E293B"/>
  <circle cx="168" cy="124" r="3.5" fill="#1E293B"/>
  <circle cx="120" cy="172" r="3.5" fill="#1E293B"/>
  <circle cx="72" cy="124" r="3.5" fill="#1E293B"/>
  <line x1="120" y1="124" x2="120" y2="90" stroke="#1E293B" stroke-width="5" stroke-linecap="round"/>
  <line x1="120" y1="124" x2="148" y2="124" stroke="#EF4444" stroke-width="4" stroke-linecap="round"/>
  <circle cx="120" cy="124" r="6" fill="#2563EB"/>`;
    }
    case 'cutting_board': {
      return `  <rect x="64" y="64" width="112" height="122" rx="18" fill="#D99B52" stroke="#78350F" stroke-width="3.5"/>
  <rect x="98" y="76" width="44" height="12" rx="6" fill="#FFF7ED" stroke="#78350F" stroke-width="2.5"/>
  <line x1="84" y1="112" x2="156" y2="112" stroke="#B45309" stroke-width="2.5" opacity="0.5"/>
  <line x1="84" y1="142" x2="156" y2="142" stroke="#B45309" stroke-width="2.5" opacity="0.5"/>`;
    }
    case 'pot_pan': {
      return `  <path d="M 48 118 L 66 118 M 174 118 L 192 118" stroke="#334155" stroke-width="8" stroke-linecap="round"/>
  <path d="M 64 104 Q 120 82 176 104 Z" fill="#EF4444" stroke="#991B1B" stroke-width="3"/>
  <circle cx="120" cy="86" r="8" fill="#334155"/>
  <rect x="64" y="104" width="112" height="68" rx="14" fill="#F87171" stroke="#991B1B" stroke-width="3"/>`;
    }
    case 'utensils': {
      return `  <ellipse cx="92" cy="92" rx="18" ry="26" fill="#CBD5E1" stroke="#475569" stroke-width="3"/>
  <rect x="87" y="116" width="10" height="64" rx="5" fill="#94A3B8" stroke="#475569" stroke-width="2.5"/>
  <line x1="138" y1="68" x2="134" y2="180" stroke="#B45309" stroke-width="6" stroke-linecap="round"/>
  <line x1="156" y1="68" x2="152" y2="180" stroke="#B45309" stroke-width="6" stroke-linecap="round"/>`;
    }
    case 'balloon': {
      return `  <path d="M 120 156 Q 108 176 124 194" fill="none" stroke="#64748B" stroke-width="3" stroke-linecap="round"/>
  <polygon points="114,156 126,156 120,148" fill="#EF4444"/>
  <ellipse cx="120" cy="102" rx="44" ry="52" fill="#EF4444" stroke="#991B1B" stroke-width="3"/>
  <ellipse cx="102" cy="84" rx="10" ry="18" transform="rotate(-20 102 84)" fill="#FCA5A5"/>`;
    }
    case 'ball': {
      return `  <circle cx="120" cy="124" r="54" fill="#FBBF24" stroke="#B45309" stroke-width="3"/>
  <path d="M 74 96 Q 120 120 166 96" fill="none" stroke="#EF4444" stroke-width="8" stroke-linecap="round"/>
  <path d="M 74 152 Q 120 128 166 152" fill="none" stroke="#3B82F6" stroke-width="8" stroke-linecap="round"/>`;
    }
    case 'kite_toy': {
      return `  <polygon points="120,52 172,112 120,168 68,112" fill="#38BDF8" stroke="#0284C7" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="120,52 172,112 120,112" fill="#FACC15"/>
  <polygon points="120,112 68,112 120,168" fill="#FB7185"/>
  <line x1="120" y1="52" x2="120" y2="168" stroke="#0F172A" stroke-width="2.5"/>
  <line x1="68" y1="112" x2="172" y2="112" stroke="#0F172A" stroke-width="2.5"/>
  <path d="M 120 168 Q 134 184 114 196" fill="none" stroke="#475569" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'music': {
      return `  <path d="M 42 146 Q 82 122 120 146 T 198 146" fill="none" stroke="#60A5FA" stroke-width="5" stroke-linecap="round" opacity="0.7"/>
  <path d="M 96 146 L 96 74 L 160 62 L 160 134" fill="none" stroke="#7C3AED" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="96" y1="92" x2="160" y2="80" stroke="#7C3AED" stroke-width="7"/>
  <ellipse cx="82" cy="150" rx="18" ry="13" transform="rotate(-18 82 150)" fill="#8B5CF6" stroke="#5B21B6" stroke-width="2.5"/>
  <ellipse cx="146" cy="138" rx="18" ry="13" transform="rotate(-18 146 138)" fill="#EC4899" stroke="#9D174D" stroke-width="2.5"/>`;
    }
    case 'circle_shape': {
      return `  <circle cx="120" cy="124" r="56" fill="#38BDF8" stroke="#0284C7" stroke-width="6"/>
  <circle cx="120" cy="124" r="28" fill="#E0F2FE" stroke="#0284C7" stroke-width="4"/>`;
    }
    case 'square_cube': {
      return `  <polygon points="74,92 102,68 174,68 146,92" fill="#FDE047" stroke="#B45309" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="146,92 174,68 174,140 146,164" fill="#F59E0B" stroke="#B45309" stroke-width="3" stroke-linejoin="round"/>
  <rect x="74" y="92" width="72" height="72" fill="#FBBF24" stroke="#B45309" stroke-width="3"/>`;
    }
    case 'star_shape': {
      return `  <polygon points="120,52 139,96 186,100 150,132 161,178 120,153 79,178 90,132 54,100 101,96" fill="#FACC15" stroke="#CA8A04" stroke-width="4" stroke-linejoin="round"/>
  <circle cx="106" cy="108" r="5" fill="#FEF9C3"/>`;
    }
    case 'line_angle': {
      return `  <path d="M 68 74 L 68 166 L 172 166" fill="none" stroke="#2563EB" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="68" y="142" width="24" height="24" fill="none" stroke="#F59E0B" stroke-width="4"/>
  <path d="M 96 96 Q 134 68 172 112" fill="none" stroke="#EC4899" stroke-width="6" stroke-linecap="round"/>`;
    }
    default: {
      // lamp_lantern
      return `  <line x1="120" y1="48" x2="120" y2="74" stroke="#B45309" stroke-width="4"/>
  <rect x="98" y="72" width="44" height="10" rx="4" fill="#FBBF24"/>
  <ellipse cx="120" cy="122" rx="48" ry="44" fill="#EF4444" stroke="#991B1B" stroke-width="3"/>
  <ellipse cx="120" cy="122" rx="26" ry="42" fill="none" stroke="#FDE047" stroke-width="2.5"/>
  <rect x="98" y="162" width="44" height="10" rx="4" fill="#FBBF24"/>
  <line x1="112" y1="172" x2="110" y2="194" stroke="#EF4444" stroke-width="3"/>
  <line x1="120" y1="172" x2="120" y2="196" stroke="#FBBF24" stroke-width="3"/>
  <line x1="128" y1="172" x2="130" y2="194" stroke="#EF4444" stroke-width="3"/>`;
    }
  }
}

function renderNatureWeatherArchetype(arch: SubjectArchetype): string {
  switch (arch) {
    case 'sun': {
      return `  <g stroke="#F59E0B" stroke-width="6" stroke-linecap="round">
    <line x1="120" y1="44" x2="120" y2="62"/>
    <line x1="120" y1="178" x2="120" y2="196"/>
    <line x1="44" y1="120" x2="62" y2="120"/>
    <line x1="178" y1="120" x2="196" y2="120"/>
    <line x1="66" y1="66" x2="80" y2="80"/>
    <line x1="160" y1="160" x2="174" y2="174"/>
    <line x1="174" y1="66" x2="160" y2="80"/>
    <line x1="80" y1="160" x2="66" y2="174"/>
  </g>
  <circle cx="120" cy="120" r="42" fill="#FDE047" stroke="#EA580C" stroke-width="3.5"/>`;
    }
    case 'morning': {
      return `  <g stroke="#F59E0B" stroke-width="5" stroke-linecap="round">
    <line x1="120" y1="62" x2="120" y2="78"/>
    <line x1="78" y1="80" x2="90" y2="92"/>
    <line x1="162" y1="80" x2="150" y2="92"/>
    <line x1="58" y1="116" x2="74" y2="120"/>
    <line x1="182" y1="116" x2="166" y2="120"/>
  </g>
  <circle cx="120" cy="134" r="38" fill="#FACC15" stroke="#EA580C" stroke-width="3"/>
  <path d="M 24 166 Q 76 124 134 156 Q 178 130 216 166 L 216 198 L 24 198 Z" fill="#4ADE80" stroke="#15803D" stroke-width="3" stroke-linejoin="round"/>
  <path d="M 62 72 Q 70 64 78 72 Q 86 64 94 72" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"/>
  <path d="M 152 60 Q 158 54 164 60 Q 170 54 176 60" fill="none" stroke="#334155" stroke-width="2.6" stroke-linecap="round"/>`;
    }
    case 'moon': {
      return `  <path d="M 144 64 A 54 54 0 1 0 174 152 A 44 44 0 1 1 144 64 Z" fill="#FDE047" stroke="#CA8A04" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="168,78 172,88 182,90 174,96 176,106 168,100 160,106 162,96 154,90 164,88" fill="#FACC15"/>
  <circle cx="72" cy="84" r="4" fill="#FDE047"/>`;
    }
    case 'sky_cloud': {
      return `  <circle cx="164" cy="86" r="24" fill="#FDE047" stroke="#F59E0B" stroke-width="2.5"/>
  <path d="M 62 152 Q 44 152 44 134 Q 44 116 64 114 Q 72 88 102 88 Q 130 88 140 108 Q 168 106 172 130 Q 176 152 152 152 Z" fill="#FFFFFF" stroke="#60A5FA" stroke-width="3.5" stroke-linejoin="round"/>`;
    }
    case 'rainbow': {
      return `  <path d="M 48 156 A 72 72 0 0 1 192 156" fill="none" stroke="#EF4444" stroke-width="11" stroke-linecap="round"/>
  <path d="M 59 156 A 61 61 0 0 1 181 156" fill="none" stroke="#F59E0B" stroke-width="11" stroke-linecap="round"/>
  <path d="M 70 156 A 50 50 0 0 1 170 156" fill="none" stroke="#FACC15" stroke-width="11" stroke-linecap="round"/>
  <path d="M 81 156 A 39 39 0 0 1 159 156" fill="none" stroke="#22C55E" stroke-width="11" stroke-linecap="round"/>
  <path d="M 92 156 A 28 28 0 0 1 148 156" fill="none" stroke="#3B82F6" stroke-width="11" stroke-linecap="round"/>
  <ellipse cx="62" cy="160" rx="24" ry="14" fill="#FFFFFF"/>
  <ellipse cx="178" cy="160" rx="24" ry="14" fill="#FFFFFF"/>`;
    }
    case 'rain': {
      return `  <path d="M 62 128 Q 44 128 44 112 Q 44 96 64 94 Q 74 70 104 70 Q 132 70 142 90 Q 168 88 172 110 Q 176 128 154 128 Z" fill="#94A3B8" stroke="#475569" stroke-width="3"/>
  <g stroke="#0284C7" stroke-width="5" stroke-linecap="round">
    <line x1="78" y1="142" x2="70" y2="164"/>
    <line x1="108" y1="146" x2="100" y2="170"/>
    <line x1="138" y1="142" x2="130" y2="164"/>
    <line x1="92" y1="172" x2="86" y2="188"/>
    <line x1="124" y1="172" x2="118" y2="188"/>
  </g>`;
    }
    case 'wind': {
      return `  <path d="M 44 102 L 154 102 Q 176 102 176 86 Q 176 70 158 70 Q 144 70 144 82" fill="none" stroke="#38BDF8" stroke-width="7" stroke-linecap="round"/>
  <path d="M 38 128 L 176 128 Q 198 128 198 144 Q 198 160 180 160 Q 166 160 166 148" fill="none" stroke="#0EA5E9" stroke-width="7" stroke-linecap="round"/>
  <path d="M 56 154 L 132 154" fill="none" stroke="#7DD3FC" stroke-width="6" stroke-linecap="round"/>
  <ellipse cx="182" cy="104" rx="12" ry="7" transform="rotate(-25 182 104)" fill="#4ADE80" stroke="#15803D" stroke-width="2"/>`;
    }
    case 'tree': {
      return `  <rect x="106" y="130" width="28" height="58" rx="6" fill="#92400E" stroke="#451A03" stroke-width="3"/>
  <circle cx="92" cy="112" r="32" fill="#22C55E" stroke="#15803D" stroke-width="3"/>
  <circle cx="148" cy="112" r="32" fill="#22C55E" stroke="#15803D" stroke-width="3"/>
  <circle cx="120" cy="84" r="36" fill="#4ADE80" stroke="#15803D" stroke-width="3"/>`;
    }
    case 'leaf': {
      return `  <path d="M 68 172 Q 66 84 168 68 Q 162 164 68 172 Z" fill="#4ADE80" stroke="#15803D" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M 58 182 L 158 78 M 98 140 L 94 110 M 122 116 L 150 118" fill="none" stroke="#14532D" stroke-width="3.5" stroke-linecap="round"/>`;
    }
    case 'grass': {
      return `  <path d="M 68 182 Q 56 128 46 106 Q 74 128 84 182 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>
  <path d="M 98 182 Q 96 112 88 82 Q 112 118 116 182 Z" fill="#4ADE80" stroke="#15803D" stroke-width="2.5"/>
  <path d="M 124 182 Q 134 106 148 78 Q 146 124 142 182 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>
  <path d="M 152 182 Q 168 128 190 104 Q 178 142 170 182 Z" fill="#4ADE80" stroke="#15803D" stroke-width="2.5"/>`;
    }
    case 'lotus': {
      return `  <ellipse cx="120" cy="166" rx="64" ry="16" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>
  <path d="M 120 156 C 84 152 68 116 84 92 C 102 104 114 126 120 156 Z" fill="#F472B6" stroke="#BE185D" stroke-width="2.5"/>
  <path d="M 120 156 C 156 152 172 116 156 92 C 138 104 126 126 120 156 Z" fill="#F472B6" stroke="#BE185D" stroke-width="2.5"/>
  <path d="M 120 158 C 96 124 98 84 120 66 C 142 84 144 124 120 158 Z" fill="#FBCFE8" stroke="#BE185D" stroke-width="2.5"/>`;
    }
    case 'flower': {
      return `  <path d="M 120 128 L 120 188" stroke="#16A34A" stroke-width="7" stroke-linecap="round"/>
  <path d="M 120 162 Q 150 144 156 162 Q 138 176 120 162 Z" fill="#4ADE80" stroke="#15803D" stroke-width="2.5"/>
  <circle cx="120" cy="74" r="22" fill="#FB7185" stroke="#BE185D" stroke-width="2.5"/>
  <circle cx="152" cy="98" r="22" fill="#FB7185" stroke="#BE185D" stroke-width="2.5"/>
  <circle cx="140" cy="134" r="22" fill="#FB7185" stroke="#BE185D" stroke-width="2.5"/>
  <circle cx="100" cy="134" r="22" fill="#FB7185" stroke="#BE185D" stroke-width="2.5"/>
  <circle cx="88" cy="98" r="22" fill="#FB7185" stroke="#BE185D" stroke-width="2.5"/>
  <circle cx="120" cy="106" r="18" fill="#FACC15" stroke="#CA8A04" stroke-width="2.5"/>`;
    }
    case 'forest': {
      return `  <rect x="68" y="140" width="14" height="44" fill="#78350F"/>
  <polygon points="75,68 42,144 108,144" fill="#16A34A" stroke="#14532D" stroke-width="3" stroke-linejoin="round"/>
  <rect x="158" y="142" width="14" height="42" fill="#78350F"/>
  <polygon points="165,76 134,146 196,146" fill="#15803D" stroke="#14532D" stroke-width="3" stroke-linejoin="round"/>
  <rect x="112" y="136" width="16" height="50" fill="#92400E"/>
  <polygon points="120,52 80,140 160,140" fill="#22C55E" stroke="#14532D" stroke-width="3" stroke-linejoin="round"/>`;
    }
    case 'garden': {
      return `  <g fill="#FEF3C7" stroke="#B45309" stroke-width="2.5">
    <rect x="48" y="116" width="18" height="62" rx="4"/>
    <rect x="86" y="116" width="18" height="62" rx="4"/>
    <rect x="136" y="116" width="18" height="62" rx="4"/>
    <rect x="174" y="116" width="18" height="62" rx="4"/>
    <rect x="42" y="134" width="156" height="12" rx="3"/>
  </g>
  <line x1="76" y1="176" x2="76" y2="96" stroke="#16A34A" stroke-width="5"/>
  <circle cx="76" cy="90" r="16" fill="#FB7185"/><circle cx="76" cy="90" r="7" fill="#FACC15"/>
  <line x1="120" y1="176" x2="120" y2="82" stroke="#16A34A" stroke-width="5"/>
  <circle cx="120" cy="76" r="18" fill="#F472B6"/><circle cx="120" cy="76" r="8" fill="#FDE047"/>
  <line x1="164" y1="176" x2="164" y2="98" stroke="#16A34A" stroke-width="5"/>
  <circle cx="164" cy="92" r="15" fill="#FBBF24"/><circle cx="164" cy="92" r="6" fill="#EA580C"/>`;
    }
    case 'mountain': {
      return `  <polygon points="32,178 96,74 160,178" fill="#64748B" stroke="#334155" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="96,74 77,105 90,100 98,108 113,102" fill="#FFFFFF"/>
  <polygon points="94,178 154,86 212,178" fill="#475569" stroke="#1E293B" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="154,86 138,112 150,108 160,115 170,110" fill="#FFFFFF"/>`;
    }
    case 'river_stream': {
      return `  <rect x="30" y="88" width="180" height="104" rx="18" fill="#86EFAC"/>
  <path d="M 108 88 C 148 112 72 142 132 192 L 176 192 C 118 142 184 112 138 88 Z" fill="#38BDF8" stroke="#0284C7" stroke-width="3"/>`;
    }
    case 'lake_pond': {
      return `  <ellipse cx="120" cy="142" rx="76" ry="38" fill="#38BDF8" stroke="#0284C7" stroke-width="3.5"/>
  <ellipse cx="92" cy="144" rx="16" ry="8" fill="#4ADE80"/>
  <circle cx="96" cy="138" r="6" fill="#F472B6"/>
  <path d="M 124 134 Q 142 128 158 134" fill="none" stroke="#E0F2FE" stroke-width="3" stroke-linecap="round"/>`;
    }
    case 'sea_beach': {
      return `  <circle cx="172" cy="72" r="22" fill="#FDE047" stroke="#F59E0B" stroke-width="2.5"/>
  <path d="M 24 132 Q 72 118 120 132 T 216 132 L 216 172 L 24 172 Z" fill="#0EA5E9"/>
  <path d="M 24 162 Q 120 148 216 168 L 216 204 L 24 204 Z" fill="#FDE68A"/>
  <line x1="82" y1="176" x2="96" y2="118" stroke="#78350F" stroke-width="4" stroke-linecap="round"/>
  <path d="M 58 120 Q 96 86 130 124 Z" fill="#EF4444" stroke="#991B1B" stroke-width="2.5"/>`;
    }
    case 'road': {
      return `  <polygon points="98,82 142,82 194,192 46,192" fill="#475569" stroke="#1E293B" stroke-width="3" stroke-linejoin="round"/>
  <line x1="120" y1="90" x2="120" y2="108" stroke="#FDE047" stroke-width="5" stroke-linecap="round"/>
  <line x1="120" y1="124" x2="120" y2="146" stroke="#FDE047" stroke-width="5" stroke-linecap="round"/>
  <line x1="120" y1="162" x2="120" y2="186" stroke="#FDE047" stroke-width="5" stroke-linecap="round"/>`;
    }
    case 'spring': {
      return `  <path d="M 42 152 Q 104 118 184 82" fill="none" stroke="#78350F" stroke-width="6" stroke-linecap="round"/>
  <circle cx="88" cy="126" r="14" fill="#F9A8D4" stroke="#DB2777" stroke-width="2"/>
  <circle cx="88" cy="126" r="5" fill="#FDE047"/>
  <circle cx="132" cy="106" r="16" fill="#F9A8D4" stroke="#DB2777" stroke-width="2"/>
  <circle cx="132" cy="106" r="5" fill="#FDE047"/>
  <circle cx="168" cy="86" r="12" fill="#FDE047" stroke="#CA8A04" stroke-width="2"/>
  <path d="M 68 68 Q 82 54 94 70 Q 106 54 120 68" fill="none" stroke="#1E293B" stroke-width="3.5" stroke-linecap="round"/>`;
    }
    case 'winter': {
      return `  <g stroke="#0284C7" stroke-width="5" stroke-linecap="round">
    <line x1="120" y1="54" x2="120" y2="174"/>
    <line x1="68" y1="84" x2="172" y2="144"/>
    <line x1="172" y1="84" x2="68" y2="144"/>
    <path d="M 108 68 L 120 80 L 132 68 M 108 160 L 120 148 L 132 160" fill="none"/>
  </g>
  <circle cx="120" cy="114" r="10" fill="#E0F2FE" stroke="#0284C7" stroke-width="3"/>`;
    }
    default: {
      // wing — feathered bird wing
      return `  <path d="M 54 156 C 58 96 112 62 186 68 C 174 96 156 108 138 112 C 162 114 176 124 166 138 C 146 140 128 140 114 142 C 134 148 142 158 128 168 C 102 170 76 168 54 156 Z" fill="#60A5FA" stroke="#1D4ED8" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M 74 142 Q 112 102 162 84 M 84 154 Q 116 128 148 124" fill="none" stroke="#EFF6FF" stroke-width="3" stroke-linecap="round"/>`;
    }
  }
}

const EXACT_SLUG_ARCHETYPE: Record<string, SubjectArchetype> = {
  'gia-dinh': 'family',
  'buoi-sang': 'morning',
  'bach-tuoc': 'octopus',
  'con-ca': 'fish',
  'coc-sua': 'milk',
  'con-meo': 'cat',
  'con-cho': 'dog',
  'con-ga': 'chicken',
  'ga': 'chicken',
  'ga-trong': 'chicken',
  'ga-mai': 'chicken',
  'con-vit': 'duck',
  'vit': 'duck',
  'vit-con': 'duck',
  'ngong-trang': 'duck',
  'con-bo': 'cow',
  'bo': 'cow',
  'trau': 'buffalo',
  'con-trau': 'buffalo',
  'ngua': 'horse',
  'con-ngua': 'horse',
  'con-voi': 'elephant',
  'con-lon': 'pig',
  'con-cuu': 'sheep_goat',
  'con-de': 'sheep_goat',
  'con-nai': 'deer',
  'con-huou': 'deer',
  'con-khi': 'monkey',
  'con-cao': 'woodland_animal',
  'con-soc': 'woodland_animal',
  'con-nhim': 'woodland_animal',
  'con-tho': 'rabbit',
  'con-gau': 'bear',
  'gau-bong': 'bear',
  'con-rua': 'turtle',
  'ca-vang': 'fish',
  'ca-chep': 'fish',
  'ca-thu': 'fish',
  'ca-chim': 'fish',
  'ca-ngu': 'fish',
  'ca-heo': 'whale_dolphin',
  'ca-voi': 'whale_dolphin',
  'con-cua': 'crab_shrimp',
  'con-tom': 'crab_shrimp',
  'oc-bien': 'shell_coral',
  'so-bien': 'shell_coral',
  'san-ho': 'shell_coral',
  'sao-bien': 'star_shape',
  'chim': 'bird',
  'chim-cong': 'peacock',
  'bo-cau': 'bird',
  'hai-au': 'bird',
  'chao-mao': 'bird',
  'con-buom': 'butterfly',
  'buom-hoa': 'butterfly',
  'buom-trang': 'butterfly',
  'con-ong': 'bee',
  'ong-mat': 'bee',
  'ong-vang': 'bee',
  'bo-rua': 'insect',
  'bo-canh': 'insect',
  'chuon-chuon': 'insect',
  'chau-chau': 'insect',
  'de-men': 'insect',
  'de-nho': 'insect',
  'dom-dom': 'insect',
  'con-kien': 'insect',
  'kien-nau': 'insect',
  'con-nhen': 'insect',
  'nhen-nho': 'insect',
  've-sau': 'insect',
  'o-to': 'car',
  'xe-do': 'car',
  'xe-buyt': 'bus',
  'xe-tai': 'truck',
  'xe-keo': 'truck',
  'tau': 'train',
  'tau-hoa': 'train',
  'tau-go': 'train',
  'xe-dien': 'train',
  'nha-ga': 'train',
  'xe-dap': 'bicycle',
  'xe-may': 'bicycle',
  'xe-noi': 'bicycle',
  'thuyen': 'boat',
  'thuyen-buom': 'boat',
  'tau-thuy': 'boat',
  'ca-no': 'boat',
  'ben-cang': 'boat',
  'may-bay': 'airplane',
  'san-bay': 'airplane',
  'banh-xe': 'wheel',
  'qua-tao': 'apple',
  'dao': 'apple',
  'qua-dao': 'apple',
  'qua-le': 'apple',
  'qua-oi': 'apple',
  'qua-man': 'apple',
  'qua-hong': 'apple',
  'qua-chuoi': 'banana',
  'qua-cam': 'citrus',
  'qua-chanh': 'citrus',
  'qua-quyt': 'citrus',
  'qua-buoi': 'citrus',
  'dua-hau': 'watermelon',
  'qua-dua': 'tropical_fruit',
  'qua-xoai': 'tropical_fruit',
  'qua-nho': 'tropical_fruit',
  'qua-mit': 'tropical_fruit',
  'qua-na': 'tropical_fruit',
  'du-du': 'tropical_fruit',
  'cay-quat': 'tropical_fruit',
  'mam-ngu': 'tropical_fruit',
  'banh-mi': 'bread',
  'banh-quy': 'bread',
  'banh-ngot': 'bread',
  'banh-bao': 'steamed_bun',
  'banh-giay': 'steamed_bun',
  'banh-chung': 'banh_chung',
  'com': 'rice_bowl',
  'bat-com': 'rice_bowl',
  'com-trang': 'rice_bowl',
  'bat': 'rice_bowl',
  'cai-bat': 'rice_bowl',
  'xoi-gac': 'rice_bowl',
  'xoi-dau': 'rice_bowl',
  'chao-am': 'rice_bowl',
  'hop-com': 'rice_bowl',
  'pho': 'noodle_soup',
  'bat-pho': 'noodle_soup',
  'bun-cha': 'noodle_soup',
  'canh-rau': 'noodle_soup',
  'sup-ga': 'noodle_soup',
  'thit-kho': 'noodle_soup',
  'ca-kho': 'noodle_soup',
  'sua': 'milk',
  'sua-tuoi': 'milk',
  'sua-am': 'milk',
  'sua-dau': 'milk',
  'sua-chua': 'milk',
  'tra': 'cup_drink',
  'tra-hoa': 'cup_drink',
  'tra-dao': 'cup_drink',
  'cai-ca': 'cup_drink',
  'cai-coc': 'cup_drink',
  'coc-nuoc': 'cup_drink',
  'binh-nuoc': 'cup_drink',
  'binh-tra': 'cup_drink',
  'cai-am': 'cup_drink',
  'phich-nuoc': 'cup_drink',
  'sinh-to': 'cup_drink',
  'trung': 'egg',
  'trung-ga': 'egg',
  'ngo': 'corn',
  'bap-ngo': 'corn',
  'ca-rot': 'carrot',
  'khoai-tay': 'potato_root',
  'khoai-lang': 'potato_root',
  'cu-cai': 'potato_root',
  'su-hao': 'potato_root',
  'bi-do': 'potato_root',
  'bi-xanh': 'potato_root',
  'ca-chua': 'apple',
  'dua-chuot': 'green_veg',
  'muop-huong': 'green_veg',
  'hat-dau': 'green_veg',
  'hanh': 'green_veg',
  'cu-hanh': 'potato_root',
  'cu-toi': 'potato_root',
  'bap-cai': 'green_veg',
  'rau-muong': 'green_veg',
  'rau-cai': 'green_veg',
  'rau-ngot': 'green_veg',
  'ban-tay': 'hand',
  'ngon-tay': 'finger',
  'canh-tay': 'arm',
  'bo-vai': 'arm',
  'ban-chan': 'foot',
  'ngon-chan': 'foot',
  'dau-goi': 'knee_leg',
  'mat': 'eye',
  'doi-mat': 'eye',
  'mui': 'nose',
  'cai-mui': 'nose',
  'mieng': 'mouth_lips',
  'cai-mieng': 'mouth_lips',
  'moi': 'mouth_lips',
  'doi-moi': 'mouth_lips',
  'nu-cuoi': 'smile',
  'rang': 'teeth',
  'ham-rang': 'teeth',
  'tai': 'ear',
  'doi-tai': 'ear',
  'toc': 'hair',
  'mai-toc': 'hair',
  'khuon-mat': 'face',
  'go-ma': 'face',
  'vang-tran': 'face',
  'ban-be': 'friends_people',
  'bup-be': 'friends_people',
  'ao-khoac': 'coat',
  'ao-am': 'coat',
  'ao-len': 'coat',
  'ao-bong': 'coat',
  'ao-so': 'coat',
  'khan-quang': 'coat',
  'gang-tay': 'hand',
  'quan': 'pants',
  'quan-dai': 'pants',
  'quan-ngan': 'pants',
  'that-lung': 'pants',
  'vay': 'dress',
  'vay-hoa': 'dress',
  'mu': 'hat',
  'chiec-mu': 'hat',
  'mu-rong': 'hat',
  'mu-len': 'hat',
  'giay': 'shoes',
  'doi-giay': 'shoes',
  'doi-dep': 'shoes',
  'doi-tat': 'shoes',
  'ban': 'table',
  'cai-ban': 'table',
  'ban-hoc': 'table',
  'ghe': 'chair',
  'cai-ghe': 'chair',
  'ghe-ngoi': 'chair',
  'ghe-da': 'chair',
  'giuong': 'bed',
  'cai-giuong': 'bed',
  'chan-am': 'bed',
  'goi': 'pillow',
  'cai-goi': 'pillow',
  'ngoi-nha': 'house',
  'mai-ngoi': 'house',
  'san-nha': 'house',
  'phong-khach': 'house',
  'phong-ngu': 'house',
  'cai-tu': 'house',
  'cua-so': 'window',
  'rem-cua': 'window',
  'cua-chinh': 'gate_door',
  'cong': 'gate_door',
  'cong-truong': 'gate_door',
  'truong': 'school',
  'truong-hoc': 'school',
  'lop-hoc': 'school',
  'san-truong': 'school',
  'thu-vien': 'school',
  'cot-co': 'school',
  'gio-hoc': 'school',
  'gio-choi': 'kite_toy',
  'bang': 'chalkboard',
  'bang-den': 'chalkboard',
  'phan-trang': 'chalkboard',
  'sach': 'book',
  'quyen-sach': 'book',
  'vo': 'book',
  'quyen-vo': 'book',
  'bai-hoc': 'book',
  'bai-tho': 'book',
  'trang-sach': 'book',
  'giay-ve': 'book',
  'cap-sach': 'book',
  'tui-xach': 'book',
  'but-muc': 'pen_pencil',
  'but-chi': 'pen_pencil',
  'but-mau': 'pen_pencil',
  'hop-but': 'pen_pencil',
  'thuoc-ke': 'pen_pencil',
  'cuc-tay': 'pen_pencil',
  'ho-dan': 'pen_pencil',
  'mau-nuoc': 'pen_pencil',
  'phong-ve': 'pen_pencil',
  'keo': 'scissors',
  'keo-thu': 'scissors',
  'dong-ho': 'clock',
  'thot': 'cutting_board',
  'cai-thot': 'cutting_board',
  'khay-go': 'cutting_board',
  'cai-noi': 'pot_pan',
  'cai-chao': 'pot_pan',
  'bep-dien': 'pot_pan',
  'tu-lanh': 'pot_pan',
  'cai-thia': 'utensils',
  'cai-muoi': 'utensils',
  'doi-dua': 'utensils',
  'cai-dia': 'utensils',
  'cai-ro': 'utensils',
  'cai-ra': 'utensils',
  'bong-bay': 'balloon',
  'qua-bong': 'ball',
  'canh-dieu': 'kite_toy',
  'chong-chong': 'kite_toy',
  'con-quay': 'kite_toy',
  'trong-nho': 'kite_toy',
  'tieng-trong': 'kite_toy',
  'ken-nho': 'music',
  'cau-truot': 'kite_toy',
  'xich-du': 'kite_toy',
  'bap-benh': 'kite_toy',
  'vong-quay': 'wheel',
  'day-nhay': 'kite_toy',
  'xep-hinh': 'square_cube',
  'khoi-go': 'square_cube',
  'bai-hat': 'music',
  'phong-nhac': 'music',
  'vong-tron': 'circle_shape',
  'hinh-tron': 'circle_shape',
  'khoi-cau': 'circle_shape',
  'vien-bi': 'circle_shape',
  'hinh-vuong': 'square_cube',
  'o-vuong': 'square_cube',
  'khoi-vuong': 'square_cube',
  'hop-vuong': 'square_cube',
  'khoi-tru': 'square_cube',
  'hinh-sao': 'star_shape',
  'ngoi-sao': 'star_shape',
  'duong-thang': 'line_angle',
  'duong-cong': 'line_angle',
  'net-thang': 'line_angle',
  'net-cong': 'line_angle',
  'net-ngang': 'line_angle',
  'net-so': 'line_angle',
  'goc-vuong': 'line_angle',
  'mat-phang': 'line_angle',
  'bong-den': 'lamp_lantern',
  'den-ban': 'lamp_lantern',
  'quat-may': 'wheel',
  'den-long': 'lamp_lantern',
  'ruoc-den': 'lamp_lantern',
  'cau-doi': 'lamp_lantern',
  'mua-lan': 'lamp_lantern',
  'cho-xuan': 'spring',
  'du-xuan': 'spring',
  'mat-troi': 'sun',
  'anh-nang': 'sun',
  'nang-am': 'sun',
  'nang-mai': 'sun',
  'troi-nang': 'sun',
  'mua-ha': 'sun',
  'suong-som': 'morning',
  'suong-mai': 'morning',
  'mat-trang': 'moon',
  'trang-ram': 'moon',
  'dem-ram': 'moon',
  'bau-troi': 'sky_cloud',
  'troi-quang': 'sky_cloud',
  'troi-mat': 'sky_cloud',
  'may': 'sky_cloud',
  'dam-may': 'sky_cloud',
  'may-trang': 'sky_cloud',
  'may-xanh': 'sky_cloud',
  'cau-vong': 'rainbow',
  'mua': 'rain',
  'mua-rao': 'rain',
  'hat-mua': 'rain',
  'troi-mua': 'rain',
  'gio': 'wind',
  'gio-mat': 'wind',
  'gio-xuan': 'wind',
  'lan-gio': 'wind',
  'cay': 'tree',
  'cay-xanh': 'tree',
  'canh-cay': 'tree',
  'hang-cay': 'tree',
  'loc-xuan': 'tree',
  'mua-thu': 'leaf',
  'la': 'leaf',
  'la-cay': 'leaf',
  'chiec-la': 'leaf',
  'co': 'grass',
  'tham-co': 'grass',
  'canh-dong': 'grass',
  'bong-hoa': 'flower',
  'hoa-hong': 'flower',
  'hoa-cuc': 'flower',
  'nu-hoa': 'flower',
  'hoa-sen': 'lotus',
  'rung': 'forest',
  'khu-rung': 'forest',
  'vuon': 'garden',
  'vuon-hoa': 'garden',
  'nui': 'mountain',
  'ngon-nui': 'mountain',
  'song': 'river_stream',
  'dong-song': 'river_stream',
  'suoi': 'river_stream',
  'con-suoi': 'river_stream',
  'ho': 'lake_pond',
  'ho-nuoc': 'lake_pond',
  'bien': 'sea_beach',
  'bai-bien': 'sea_beach',
  'song-bien': 'sea_beach',
  'nuoc-bien': 'cup_drink',
  'cat-trang': 'sea_beach',
  'con-duong': 'road',
  'mua-xuan': 'spring',
  'hoa-dao': 'spring',
  'hoa-mai': 'spring',
  'mua-dong': 'winter',
  'canh': 'wing',
};

export function classifySubjectArchetype(
  slug: string,
  vietnameseLabel: string,
  categoryHint?: string,
): SubjectArchetype {
  const cleanSlug = slugify(slug);
  if (EXACT_SLUG_ARCHETYPE[cleanSlug]) {
    return EXACT_SLUG_ARCHETYPE[cleanSlug];
  }

  const label = vietnameseLabel.normalize('NFC').toLowerCase();
  const hint = (categoryHint ?? '').normalize('NFC').toLowerCase();

  if (cleanSlug.startsWith('nuoc-')) return 'cup_drink';
  if (cleanSlug.startsWith('chim-')) return 'bird';
  if (label.includes('mèo') || cleanSlug.startsWith('meo')) return 'cat';
  if (label.includes('chó') || cleanSlug === 'cho') return 'dog';
  if (label.includes('gà')) return 'chicken';
  if (label.includes('vịt') || label.includes('ngỗng')) return 'duck';
  if (label.includes('trâu')) return 'buffalo';
  if (label.includes('bò')) return 'cow';
  if (label.includes('ngựa')) return 'horse';
  if (label.includes('voi')) return label.includes('cá') ? 'whale_dolphin' : 'elephant';
  if (label.includes('bạch tuộc')) return 'octopus';
  if (label.includes('cá')) return 'fish';
  if (label.includes('cua') || label.includes('tôm')) return 'crab_shrimp';
  if (label.includes('ốc') || label.includes('sò')) return 'shell_coral';
  if (label.includes('thỏ')) return 'rabbit';
  if (label.includes('gấu')) return 'bear';
  if (label.includes('ếch')) return 'frog';
  if (label.includes('rùa') && !label.includes('bọ')) return 'turtle';
  if (label.includes('bướm')) return 'butterfly';
  if (label.includes('ong')) return 'bee';
  if (label.includes('chim')) return 'bird';
  if (label.includes('máy bay')) return 'airplane';
  if (label.includes('thuyền') || label.includes('tàu thủy')) return 'boat';
  if (label.includes('xe đạp')) return 'bicycle';
  if (label.includes('xe buýt')) return 'bus';
  if (label.includes('xe tải')) return 'truck';
  if (label.includes('tàu') || label.includes('xe điện')) return 'train';
  if (label.includes('ô tô') || label.includes('xe')) return 'car';
  if (label.includes('chuối')) return 'banana';
  if (label.includes('cam') || label.includes('chanh') || label.includes('bưởi')) return 'citrus';
  if (label.includes('táo') || label.includes('đào') || label.includes('lê')) return 'apple';
  if (label.includes('dưa hấu')) return 'watermelon';
  if (label.includes('quả') || label.includes('xoài') || label.includes('dứa')) return 'tropical_fruit';
  if (label.includes('bánh chưng')) return 'banh_chung';
  if (label.includes('bánh bao')) return 'steamed_bun';
  if (label.includes('bánh')) return 'bread';
  if (label.includes('phở') || label.includes('bún') || label.includes('canh') || label.includes('súp')) return 'noodle_soup';
  if (label.includes('cơm') || label.includes('bát') || label.includes('xôi') || label.includes('cháo')) return 'rice_bowl';
  if (label.includes('sữa')) return 'milk';
  if (label.includes('trà') || label.includes('nước') || label.includes('cốc') || label.includes('ly')) return 'cup_drink';
  if (label.includes('trứng')) return 'egg';
  if (label.includes('ngô') || label.includes('bắp')) return 'corn';
  if (label.includes('khoai') || label.includes('củ')) return 'potato_root';
  if (label.includes('rau') || label.includes('hành')) return 'green_veg';
  if (label.includes('gia đình') || label.includes('bố mẹ') || label.includes('ông') || label.includes('bà')) return 'family';
  if (label.includes('cô giáo') || label.includes('thầy giáo') || label.includes('bạn')) return 'friends_people';
  if (label.includes('ngón tay')) return 'finger';
  if (label.includes('bàn tay') || label.includes('tay')) return 'hand';
  if (label.includes('chân') || label.includes('gối')) return 'foot';
  if (label.includes('mắt')) return 'eye';
  if (label.includes('mũi')) return 'nose';
  if (label.includes('răng')) return 'teeth';
  if (label.includes('cười')) return 'smile';
  if (label.includes('miệng') || label.includes('môi')) return 'mouth_lips';
  if (label.includes('tai')) return 'ear';
  if (label.includes('tóc')) return 'hair';
  if (label.includes('mặt')) return 'face';
  if (label.includes('áo')) return 'coat';
  if (label.includes('quần')) return 'pants';
  if (label.includes('váy')) return 'dress';
  if (label.includes('mũ') || label.includes('nón')) return 'hat';
  if (label.includes('giày') || label.includes('dép')) return 'shoes';
  if (label.includes('bàn')) return 'table';
  if (label.includes('ghế')) return 'chair';
  if (label.includes('giường')) return 'bed';
  if (label.includes('gối')) return 'pillow';
  if (label.includes('cửa sổ')) return 'window';
  if (label.includes('cổng') || label.includes('cửa')) return 'gate_door';
  if (label.includes('nhà')) return 'house';
  if (label.includes('trường') || label.includes('lớp')) return 'school';
  if (label.includes('bảng')) return 'chalkboard';
  if (label.includes('sách') || label.includes('vở') || label.includes('thơ')) return 'book';
  if (label.includes('bút')) return 'pen_pencil';
  if (label.includes('kéo')) return 'scissors';
  if (label.includes('đồng hồ')) return 'clock';
  if (label.includes('hát') || label.includes('nhạc')) return 'music';
  if (label.includes('bóng bay')) return 'balloon';
  if (label.includes('bóng')) return 'ball';
  if (label.includes('sáng')) return 'morning';
  if (label.includes('nắng') || label.includes('mặt trời')) return 'sun';
  if (label.includes('trăng')) return 'moon';
  if (label.includes('sao')) return 'star_shape';
  if (label.includes('mưa')) return 'rain';
  if (label.includes('gió')) return 'wind';
  if (label.includes('mây') || label.includes('trời')) return 'sky_cloud';
  if (label.includes('xuân')) return 'spring';
  if (label.includes('đông')) return 'winter';
  if (label.includes('rừng')) return 'forest';
  if (label.includes('vườn')) return 'garden';
  if (label.includes('hoa')) return 'flower';
  if (label.includes('lá')) return 'leaf';
  if (label.includes('cỏ')) return 'grass';
  if (label.includes('cây')) return 'tree';
  if (label.includes('núi')) return 'mountain';
  if (label.includes('sông') || label.includes('suối')) return 'river_stream';
  if (label.includes('hồ')) return 'lake_pond';
  if (label.includes('biển')) return 'sea_beach';
  if (label.includes('đường')) return 'road';

  if (hint.includes('con-vat')) return 'dog';
  if (hint.includes('con-trung')) return 'butterfly';
  if (hint.includes('chim')) return 'bird';
  if (hint.includes('ca-va-bien')) return 'fish';
  if (hint.includes('trai-cay')) return 'apple';
  if (hint.includes('rau-cu')) return 'carrot';
  if (hint.includes('thuc-an')) return 'rice_bowl';
  if (hint.includes('do-uong')) return 'cup_drink';
  if (hint.includes('quan-ao')) return 'coat';
  if (hint.includes('do-dung-hoc-tap') || hint.includes('truong-hoc')) return 'book';
  if (hint.includes('do-choi')) return 'kite_toy';
  if (hint.includes('nha-cua')) return 'house';
  if (hint.includes('do-bep')) return 'pot_pan';
  if (hint.includes('phuong-tien')) return 'car';
  if (hint.includes('thoi-tiet')) return 'sky_cloud';
  return 'flower';
}

const ANIMAL_ARCHETYPES = new Set<SubjectArchetype>([
  'cat', 'dog', 'chicken', 'duck', 'cow', 'buffalo', 'horse', 'elephant',
  'pig', 'sheep_goat', 'deer', 'monkey', 'woodland_animal', 'rabbit', 'bear',
  'frog', 'turtle', 'fish', 'whale_dolphin', 'octopus', 'crab_shrimp',
  'shell_coral', 'bird', 'peacock', 'butterfly', 'bee', 'insect',
]);

const VEHICLE_FOOD_ARCHETYPES = new Set<SubjectArchetype>([
  'car', 'bus', 'truck', 'train', 'bicycle', 'boat', 'airplane', 'wheel',
  'apple', 'banana', 'citrus', 'watermelon', 'tropical_fruit', 'bread',
  'steamed_bun', 'banh_chung', 'rice_bowl', 'noodle_soup', 'milk',
  'cup_drink', 'egg', 'corn', 'potato_root', 'carrot', 'green_veg',
]);

const BODY_HOME_ARCHETYPES = new Set<SubjectArchetype>([
  'hand', 'finger', 'arm', 'foot', 'knee_leg', 'eye', 'nose', 'mouth_lips',
  'smile', 'teeth', 'ear', 'hair', 'face', 'family', 'friends_people',
  'coat', 'pants', 'dress', 'hat', 'shoes', 'table', 'chair', 'bed', 'pillow',
  'house', 'window', 'gate_door', 'school', 'chalkboard', 'book',
  'pen_pencil', 'scissors', 'clock', 'cutting_board', 'pot_pan', 'utensils',
  'balloon', 'ball', 'kite_toy', 'music', 'circle_shape', 'square_cube',
  'star_shape', 'line_angle', 'lamp_lantern',
]);

function pickBackdropKind(arch: SubjectArchetype): CardPalette['backdropKind'] {
  if (['fish', 'whale_dolphin', 'octopus', 'crab_shrimp', 'shell_coral', 'duck', 'boat', 'sea_beach', 'lake_pond', 'river_stream'].includes(arch)) {
    return 'water';
  }
  if (['bird', 'airplane', 'balloon', 'kite_toy', 'sun', 'morning', 'moon', 'sky_cloud', 'rainbow', 'rain', 'wind', 'winter', 'wing', 'star_shape'].includes(arch)) {
    return 'sky';
  }
  if (['cat', 'dog', 'chicken', 'cow', 'buffalo', 'horse', 'elephant', 'pig', 'sheep_goat', 'deer', 'monkey', 'woodland_animal', 'rabbit', 'bear', 'frog', 'turtle', 'peacock', 'butterfly', 'bee', 'insect', 'tree', 'leaf', 'grass', 'flower', 'lotus', 'forest', 'garden', 'mountain', 'road', 'spring', 'bicycle'].includes(arch)) {
    return 'meadow';
  }
  if (VEHICLE_FOOD_ARCHETYPES.has(arch)) {
    return 'warm';
  }
  return 'room';
}

export function renderSubjectIllustrationSvg(
  slug: string,
  vietnameseLabel: string,
  categoryHint?: string,
): string {
  const safeLabel = escapeXml(vietnameseLabel.trim() || slug);
  const arch = classifySubjectArchetype(slug, vietnameseLabel, categoryHint);
  const variant = hashInt(`${slug}:${arch}`);
  const palette = pickPalette(pickBackdropKind(arch), `${slug}:${categoryHint ?? ''}`);

  let shapes: string;
  if (ANIMAL_ARCHETYPES.has(arch)) {
    shapes = renderAnimalArchetype(arch, variant);
  } else if (VEHICLE_FOOD_ARCHETYPES.has(arch)) {
    shapes = renderVehicleOrFoodArchetype(arch, variant);
  } else if (BODY_HOME_ARCHETYPES.has(arch)) {
    shapes = renderBodyClothingHomeArchetype(arch, variant);
  } else {
    shapes = renderNatureWeatherArchetype(arch);
  }

  return renderCardFrame(safeLabel, palette, shapes);
}

export function renderTopicIllustrationSvg(topicSlug: string, topicLabel: string): string {
  const clean = slugify(topicSlug || topicLabel);
  const safeLabel = escapeXml(topicLabel.trim() || topicSlug);

  switch (clean) {
    case 'mau-sac': {
      const palette = pickPalette('warm', clean);
      return renderCardFrame(
        safeLabel,
        palette,
        `  <path d="M 56 124 C 56 76 96 56 136 64 C 176 72 192 108 176 142 C 166 164 138 158 134 142 C 130 128 110 132 106 148 C 102 168 56 164 56 124 Z" fill="#FDE68A" stroke="#92400E" stroke-width="3.5"/>
  <circle cx="88" cy="104" r="12" fill="#EF4444"/>
  <circle cx="116" cy="86" r="12" fill="#3B82F6"/>
  <circle cx="148" cy="96" r="12" fill="#22C55E"/>
  <circle cx="156" cy="126" r="11" fill="#A855F7"/>
  <circle cx="84" cy="136" r="9" fill="#FFFFFF" stroke="#92400E" stroke-width="2"/>
  <line x1="128" y1="176" x2="188" y2="116" stroke="#78350F" stroke-width="7" stroke-linecap="round"/>`,
      );
    }
    case 'so-dem': {
      const palette = pickPalette('room', clean);
      return renderCardFrame(
        safeLabel,
        palette,
        `  <rect x="52" y="64" width="136" height="116" rx="12" fill="none" stroke="#92400E" stroke-width="8"/>
  <line x1="56" y1="94" x2="184" y2="94" stroke="#64748B" stroke-width="4"/>
  <line x1="56" y1="124" x2="184" y2="124" stroke="#64748B" stroke-width="4"/>
  <line x1="56" y1="154" x2="184" y2="154" stroke="#64748B" stroke-width="4"/>
  <circle cx="80" cy="94" r="11" fill="#EF4444"/>
  <circle cx="80" cy="124" r="11" fill="#F59E0B"/><circle cx="106" cy="124" r="11" fill="#F59E0B"/>
  <circle cx="80" cy="154" r="11" fill="#22C55E"/><circle cx="106" cy="154" r="11" fill="#22C55E"/><circle cx="132" cy="154" r="11" fill="#22C55E"/>`,
      );
    }
    case 'vi-tri-va-phuong-huong': {
      const palette = pickPalette('sky', clean);
      return renderCardFrame(
        safeLabel,
        palette,
        `  <circle cx="120" cy="124" r="56" fill="#FFFFFF" stroke="#2563EB" stroke-width="5"/>
  <polygon points="120,74 134,124 120,114 106,124" fill="#EF4444"/>
  <polygon points="120,174 134,124 120,134 106,124" fill="#94A3B8"/>
  <polygon points="70,124 120,110 110,124 120,138" fill="#38BDF8"/>
  <polygon points="170,124 120,110 130,124 120,138" fill="#38BDF8"/>
  <circle cx="120" cy="124" r="7" fill="#1E293B"/>`,
      );
    }
    case 'an-toan': {
      const palette = pickPalette('sky', clean);
      return renderCardFrame(
        safeLabel,
        palette,
        `  <rect x="114" y="160" width="12" height="34" fill="#475569"/>
  <rect x="88" y="54" width="64" height="110" rx="18" fill="#1E293B" stroke="#475569" stroke-width="3"/>
  <circle cx="120" cy="78" r="13" fill="#EF4444"/>
  <circle cx="120" cy="109" r="13" fill="#FACC15"/>
  <circle cx="120" cy="140" r="13" fill="#22C55E"/>`,
      );
    }
    case 'chao-hoi-va-le-phep': {
      const palette = pickPalette('warm', clean);
      return renderCardFrame(
        safeLabel,
        palette,
        `  <path d="M 164 62 C 156 52 144 58 146 68 C 148 78 164 88 164 88 C 164 88 180 78 182 68 C 184 58 172 52 164 62 Z" fill="#FB7185"/>
  <circle cx="116" cy="96" r="26" fill="#FED7AA" stroke="#9A3412" stroke-width="3"/>
  <path d="M 90 92 Q 116 64 142 92 Z" fill="#451A03"/>
  <path d="M 106 98 Q 110 92 114 98 M 120 98 Q 124 92 128 98" fill="none" stroke="#1E293B" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M 108 108 Q 116 116 124 108" fill="none" stroke="#9A3412" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M 84 176 L 92 126 Q 116 120 140 126 L 148 176 Z" fill="#38BDF8" stroke="#0284C7" stroke-width="3"/>
  <path d="M 94 144 L 116 134 L 138 144" fill="none" stroke="#FED7AA" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    }
    case 'nghe-nghiep': {
      const palette = pickPalette('room', clean);
      return renderCardFrame(
        safeLabel,
        palette,
        `  <path d="M 64 144 Q 64 96 120 96 Q 176 96 176 144 Z" fill="#FACC15" stroke="#B45309" stroke-width="3.5"/>
  <rect x="52" y="142" width="136" height="14" rx="7" fill="#F59E0B" stroke="#B45309" stroke-width="3"/>
  <rect x="108" y="108" width="24" height="24" rx="5" fill="#FFFFFF"/>
  <line x1="120" y1="113" x2="120" y2="127" stroke="#EF4444" stroke-width="5" stroke-linecap="round"/>
  <line x1="113" y1="120" x2="127" y2="120" stroke="#EF4444" stroke-width="5" stroke-linecap="round"/>`,
      );
    }
    case 'hanh-dong': {
      const palette = pickPalette('meadow', clean);
      return renderCardFrame(
        safeLabel,
        palette,
        `  <path d="M 68 152 Q 120 44 172 152" fill="none" stroke="#EC4899" stroke-width="4" stroke-dasharray="6 4"/>
  <circle cx="120" cy="96" r="20" fill="#FED7AA" stroke="#9A3412" stroke-width="2.5"/>
  <path d="M 102 92 Q 120 72 138 92 Z" fill="#451A03"/>
  <path d="M 102 154 L 108 118 Q 120 114 132 118 L 138 154 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>
  <path d="M 106 126 L 72 146 M 134 126 L 168 146 M 112 154 L 104 176 M 128 154 L 136 176" stroke="#9A3412" stroke-width="6" stroke-linecap="round"/>`,
      );
    }
    default: {
      const topicToRepSlug: Record<string, [string, string]> = {
        'con-vat': ['con-meo', topicLabel],
        'con-trung': ['con-buom', topicLabel],
        'chim': ['chim', topicLabel],
        'ca-va-bien': ['con-ca', topicLabel],
        'trai-cay': ['qua-tao', topicLabel],
        'rau-cu': ['ca-rot', topicLabel],
        'thuc-an': ['bat-com', topicLabel],
        'do-uong': ['coc-sua', topicLabel],
        'hinh-khoi': ['khoi-vuong', topicLabel],
        'gia-dinh': ['gia-dinh', topicLabel],
        'co-the': ['ban-tay', topicLabel],
        'quan-ao': ['ao-khoac', topicLabel],
        'do-dung-hoc-tap': ['quyen-sach', topicLabel],
        'do-choi': ['qua-bong', topicLabel],
        'nha-cua': ['ngoi-nha', topicLabel],
        'do-bep': ['cai-noi', topicLabel],
        'phuong-tien': ['o-to', topicLabel],
        'thoi-tiet': ['cau-vong', topicLabel],
        'thien-nhien': ['cay-xanh', topicLabel],
        'mua-va-le-tet': ['den-long', topicLabel],
        'cam-xuc': ['nu-cuoi', topicLabel],
        'truong-hoc': ['truong-hoc', topicLabel],
        'thoi-gian': ['dong-ho', topicLabel],
      };
      const mapped = topicToRepSlug[clean] ?? [clean, topicLabel];
      return renderSubjectIllustrationSvg(mapped[0], mapped[1], clean);
    }
  }
}

const EXTRA_AND_CANDIDATE_LABELS: Record<string, string> = {
  'gia-dinh': 'Gia đình',
  'buoi-sang': 'Buổi sáng',
  'bach-tuoc': 'Bạch tuộc',
  'con-ca': 'Con cá',
  'coc-sua': 'Cốc sữa',
  'con-meo': 'Con mèo',
  'con-cho': 'Con chó',
  'con-ga': 'Con gà',
  'con-vit': 'Con vịt',
  'con-bo': 'Con bò',
  'con-voi': 'Con voi',
  'qua-tao': 'Quả táo',
  'qua-chuoi': 'Quả chuối',
  'qua-cam': 'Quả cam',
  'cai-ban': 'Cái bàn',
  'cai-ghe': 'Cái ghế',
  'cai-ca': 'Cái ca',
  'quyen-sach': 'Quyển sách',
  'doi-dep': 'Đôi dép',
  'chiec-mu': 'Chiếc mũ',
  'o-to': 'Ô tô',
  'xe-dap': 'Xe đạp',
  'bong-bay': 'Bóng bay',
  'ngoi-sao': 'Ngôi sao',
  'mat-troi': 'Mặt trời',
  'dam-may': 'Đám mây',
  'bong-hoa': 'Bông hoa',
  'ngoi-nha': 'Ngôi nhà',
  // All 79 CC0 Vietnamese candidate slugs
  'ao-khoac': 'Áo khoác',
  'bai-hat': 'Bài hát',
  'bai-tho': 'Bài thơ',
  'ban-chan': 'Bàn chân',
  'ban-tay': 'Bàn tay',
  'ban': 'Cái bàn',
  'bang': 'Bảng học',
  'banh-mi': 'Bánh mì',
  'banh-xe': 'Bánh xe',
  'bat': 'Cái bát',
  'bau-troi': 'Bầu trời',
  'bien': 'Biển xanh',
  'bo': 'Con bò',
  'but-muc': 'Bút mực',
  'canh-tay': 'Cánh tay',
  'canh': 'Đôi cánh',
  'cay': 'Cây xanh',
  'chim': 'Con chim',
  'co': 'Thảm cỏ',
  'com': 'Bát cơm',
  'con-duong': 'Con đường',
  'cong': 'Cánh cổng',
  'cua-so': 'Cửa sổ',
  'dao': 'Quả đào',
  'dau-goi': 'Đầu gối',
  'dong-ho': 'Đồng hồ',
  'ga': 'Con gà',
  'ghe': 'Cái ghế',
  'giay': 'Đôi giày',
  'gio': 'Làn gió',
  'giuong': 'Cái giường',
  'goi': 'Cái gối',
  'hanh': 'Hành lá',
  'ho': 'Hồ nước',
  'keo': 'Cái kéo',
  'khoai-tay': 'Khoai tây',
  'khuon-mat': 'Khuôn mặt',
  'la': 'Chiếc lá',
  'lop-hoc': 'Lớp học',
  'mat': 'Đôi mắt',
  'may-bay': 'Máy bay',
  'may': 'Đám mây',
  'mieng': 'Cái miệng',
  'moi': 'Đôi môi',
  'mu': 'Chiếc mũ',
  'mua-dong': 'Mùa đông',
  'mua-xuan': 'Mùa xuân',
  'mua': 'Cơn mưa',
  'mui': 'Cái mũi',
  'ngo': 'Bắp ngô',
  'ngon-tay': 'Ngón tay',
  'ngua': 'Con ngựa',
  'nu-cuoi': 'Nụ cười',
  'nui': 'Ngọn núi',
  'pho': 'Bát phở',
  'quan': 'Chiếc quần',
  'rang': 'Hàm răng',
  'rung': 'Khu rừng',
  'sach': 'Quyển sách',
  'song': 'Dòng sông',
  'sua': 'Cốc sữa',
  'suoi': 'Con suối',
  'tai': 'Đôi tai',
  'tau': 'Đoàn tàu',
  'thot': 'Cái thớt',
  'thuyen': 'Chiếc thuyền',
  'toc': 'Mái tóc',
  'tra': 'Tách trà',
  'trau': 'Con trâu',
  'trung': 'Quả trứng',
  'truong': 'Trường học',
  'vay': 'Chiếc váy',
  'vit': 'Con vịt',
  'vo': 'Quyển vở',
  'vong-tron': 'Vòng tròn',
  'vuon': 'Khu vườn',
  'xe-buyt': 'Xe buýt',
  'xe-dien': 'Xe điện',
  'xe-tai': 'Xe tải',
};

function capitalizeFirst(value: string): string {
  const norm = value.normalize('NFC').trim();
  if (!norm) return '';
  return (norm[0].toUpperCase() + norm.slice(1)).normalize('NFC');
}

async function main() {
  const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const itemsDir = resolve(workspaceRoot, 'apps/web/public/illustrations/items');
  const topicsDir = resolve(workspaceRoot, 'apps/web/public/illustrations/topics');

  await mkdir(itemsDir, { recursive: true });
  await mkdir(topicsDir, { recursive: true });

  // Dynamic import to gather every canonical noun2 + topicSlug from generate-content-library-10k.ts
  const { buildContentLibrary10k } = await import('./generate-content-library-10k.js');
  const lib = buildContentLibrary10k();

  const itemMetadata = new Map<string, { label: string; topicHint?: string }>();

  // 1. Seed from existing files in apps/web/public/illustrations/items/*.svg (preserves existing diacritic aria-label)
  const existingFiles = await readdir(itemsDir);
  for (const fileName of existingFiles) {
    if (!fileName.endsWith('.svg')) continue;
    const itemSlug = fileName.slice(0, -4);
    let existingLabel = EXTRA_AND_CANDIDATE_LABELS[itemSlug] ?? '';
    if (!existingLabel) {
      try {
        const rawSvg = await readFile(resolve(itemsDir, fileName), 'utf8');
        const ariaMatch = rawSvg.match(/aria-label="([^"]+)"/);
        if (ariaMatch && ariaMatch[1]) {
          existingLabel = ariaMatch[1].trim();
        }
      } catch {
        // Ignore read errors and fall back to 10k lexicon
      }
    }
    itemMetadata.set(itemSlug, { label: existingLabel || itemSlug });
  }

  // 2. Populate canonical Vietnamese labels & topic hints from 10k PICTURE_NAMING items
  for (const item of lib.items) {
    if (item.promptImage && item.promptImage.startsWith('/illustrations/items/') && item.promptImage.endsWith('.svg')) {
      const itemSlug = item.promptImage.slice('/illustrations/items/'.length, -4);
      const topicHint = slugify(item.topic);
      if (item.contentUnit === 'WORD' && item.syllableCount <= 2 && slugify(item.targetText) === itemSlug) {
        itemMetadata.set(itemSlug, { label: capitalizeFirst(item.targetText), topicHint });
      } else if (!itemMetadata.has(itemSlug) || itemMetadata.get(itemSlug)?.label === itemSlug) {
        itemMetadata.set(itemSlug, {
          label: EXTRA_AND_CANDIDATE_LABELS[itemSlug] ?? capitalizeFirst(item.targetText),
          topicHint,
        });
      }
    }
  }

  // 3. Ensure all required starter/curated & 79 CC0 candidate slugs are present with proper diacritic Vietnamese labels
  for (const [slug, label] of Object.entries(EXTRA_AND_CANDIDATE_LABELS)) {
    const prev = itemMetadata.get(slug);
    itemMetadata.set(slug, { label, topicHint: prev?.topicHint });
  }

  let writtenItems = 0;
  for (const [slug, meta] of [...itemMetadata.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const svg = renderSubjectIllustrationSvg(slug, meta.label, meta.topicHint);
    await writeFile(resolve(itemsDir, `${slug}.svg`), svg, 'utf8');
    writtenItems++;
  }

  let writtenTopics = 0;
  for (const topic of CONTENT_TOPICS_30 as readonly ContentTopic[]) {
    const topicSlug = slugify(topic);
    const topicLabel = capitalizeFirst(topic);
    const svg = renderTopicIllustrationSvg(topicSlug, topicLabel);
    await writeFile(resolve(topicsDir, `${topicSlug}.svg`), svg, 'utf8');
    writtenTopics++;
  }

  console.log(`Generated ${writtenItems} item SVGs and ${writtenTopics} topic SVGs (zero <text>/<tspan>).`);
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(currentFile)) {
  void main().catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  });
}
