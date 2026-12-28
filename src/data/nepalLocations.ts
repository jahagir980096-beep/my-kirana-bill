import rawData from './nepalLocations.json';
import { toNepaliDigits } from '../utils/formatters';
import { transliterateToNepali } from '../utils/transliterate';

export type LocalLevelTypeCode = 1 | 2 | 3 | 4;

export interface NepalProvince {
  id: number;
  nameEn: string;
  nameNe: string;
}

export interface NepalDistrict {
  id: number;
  provinceId: number;
  nameEn: string;
  nameNe: string;
}

export interface NepalLocalLevel {
  id: number;
  districtId: number;
  typeCode: LocalLevelTypeCode;
  typeEn: string;
  typeNe: string;
  nameEn: string;
  nameNe: string;
  wardsCount: number;
  fullNameEn: string;
  fullNameNe: string;
}

const TYPE_EN: Record<LocalLevelTypeCode, string> = {
  1: 'Metropolitan City',
  2: 'Sub-Metropolitan City',
  3: 'Municipality',
  4: 'Rural Municipality',
};

const TYPE_NE: Record<LocalLevelTypeCode, string> = {
  1: 'महानगरपालिका',
  2: 'उपमहानगरपालिका',
  3: 'नगरपालिका',
  4: 'गाउँपालिका',
};

type RawProvince = [number, string, string];
type RawDistrict = [number, number, string, string];
type RawLocalLevel = [number, number, number, string, string, number];

const data = rawData as {
  provinces: RawProvince[];
  districts: RawDistrict[];
  localLevels: RawLocalLevel[];
};

export const NEPAL_PROVINCES: NepalProvince[] = data.provinces.map(
  ([id, nameEn, nameNe]) => ({
    id,
    nameEn,
    nameNe,
  }),
);

export const NEPAL_DISTRICTS: NepalDistrict[] = data.districts.map(
  ([id, provinceId, nameEn, nameNe]) => ({
    id,
    provinceId,
    nameEn,
    nameNe,
  }),
);

export const NEPAL_LOCAL_LEVELS: NepalLocalLevel[] = data.localLevels.map(
  ([id, districtId, typeCodeRaw, nameEn, nameNe, wardsCount]) => {
    const typeCode = (
      typeCodeRaw >= 1 && typeCodeRaw <= 4 ? typeCodeRaw : 4
    ) as LocalLevelTypeCode;
    const typeEn = TYPE_EN[typeCode];
    const typeNe = TYPE_NE[typeCode];
    return {
      id,
      districtId,
      typeCode,
      typeEn,
      typeNe,
      nameEn,
      nameNe,
      wardsCount,
      fullNameEn: `${nameEn} ${typeEn}`,
      fullNameNe: `${nameNe} ${typeNe}`,
    };
  },
);

const PROVINCE_MAP = new Map<number, NepalProvince>(
  NEPAL_PROVINCES.map((p) => [p.id, p]),
);
const DISTRICT_MAP = new Map<number, NepalDistrict>(
  NEPAL_DISTRICTS.map((d) => [d.id, d]),
);
const LOCAL_LEVEL_MAP = new Map<number, NepalLocalLevel>(
  NEPAL_LOCAL_LEVELS.map((l) => [l.id, l]),
);

const DISTRICTS_BY_PROVINCE = new Map<number, NepalDistrict[]>();
for (const d of NEPAL_DISTRICTS) {
  const list = DISTRICTS_BY_PROVINCE.get(d.provinceId) ?? [];
  list.push(d);
  DISTRICTS_BY_PROVINCE.set(d.provinceId, list);
}

const LOCAL_LEVELS_BY_DISTRICT = new Map<number, NepalLocalLevel[]>();
for (const ll of NEPAL_LOCAL_LEVELS) {
  const list = LOCAL_LEVELS_BY_DISTRICT.get(ll.districtId) ?? [];
  list.push(ll);
  LOCAL_LEVELS_BY_DISTRICT.set(ll.districtId, list);
}

export function getProvinceById(id: number | null | undefined): NepalProvince | undefined {
  return id ? PROVINCE_MAP.get(id) : undefined;
}

export function getDistrictById(id: number | null | undefined): NepalDistrict | undefined {
  return id ? DISTRICT_MAP.get(id) : undefined;
}

export function getLocalLevelById(id: number | null | undefined): NepalLocalLevel | undefined {
  return id ? LOCAL_LEVEL_MAP.get(id) : undefined;
}

export function getDistrictsByProvince(provinceId: number | null | undefined): NepalDistrict[] {
  if (!provinceId) return [];
  return DISTRICTS_BY_PROVINCE.get(provinceId) ?? [];
}

export function getLocalLevelsByDistrict(districtId: number | null | undefined): NepalLocalLevel[] {
  if (!districtId) return [];
  return LOCAL_LEVELS_BY_DISTRICT.get(districtId) ?? [];
}

export interface FormatNepalAddressInput {
  province?: NepalProvince;
  district?: NepalDistrict;
  localLevel?: NepalLocalLevel;
  ward?: number | string | null;
  toleEn?: string;
  toleNe?: string;
  includeProvince?: boolean;
}

/**
 * Formats bilingual Nepal receipt address strings from structured selections.
 * Example:
 *  EN: "Bhantabari, Koshi Rural Municipality-8, Sunsari"
 *  NE: "भान्टाबारी, कोशी गाउँपालिका-८, सुनसरी"
 */
export function formatNepalAddress({
  province,
  district,
  localLevel,
  ward,
  toleEn = '',
  toleNe = '',
  includeProvince = false,
}: FormatNepalAddressInput): { addressEn: string; addressNe: string } {
  const cleanToleEn = toleEn.trim();
  const cleanToleNe = toleNe.trim() || (cleanToleEn ? transliterateToNepali(cleanToleEn) : '');
  const wardNum =
    typeof ward === 'number'
      ? ward > 0
        ? String(ward)
        : ''
      : (ward ?? '').trim().replace(/[^0-9]/g, '');

  const partsEn: string[] = [];
  const partsNe: string[] = [];

  if (cleanToleEn) partsEn.push(cleanToleEn);
  if (cleanToleNe) partsNe.push(cleanToleNe);

  if (localLevel) {
    partsEn.push(wardNum ? `${localLevel.fullNameEn}-${wardNum}` : localLevel.fullNameEn);
    partsNe.push(
      wardNum ? `${localLevel.fullNameNe}-${toNepaliDigits(wardNum)}` : localLevel.fullNameNe,
    );
  } else if (wardNum) {
    partsEn.push(`Ward-${wardNum}`);
    partsNe.push(`वडा-${toNepaliDigits(wardNum)}`);
  }

  if (district) {
    partsEn.push(district.nameEn);
    partsNe.push(district.nameNe);
  }

  if (includeProvince && province) {
    partsEn.push(province.nameEn);
    partsNe.push(province.nameNe);
  }

  return {
    addressEn: partsEn.join(', '),
    addressNe: partsNe.join(', '),
  };
}
