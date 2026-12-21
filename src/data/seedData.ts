import { AssessmentConfig, ClassRoom, Student } from '../types/academic';

export const INITIAL_CLASSES: ClassRoom[] = [
  {
    id: 'cls-x-ipa-1',
    name: 'X IPA 1',
    grade: 10,
    subject: 'Matematika Wajib',
    kkm: 75,
    createdAt: '2026-07-15T08:00:00.000Z',
  },
  {
    id: 'cls-x-ipa-2',
    name: 'X IPA 2',
    grade: 10,
    subject: 'Matematika Wajib',
    kkm: 75,
    createdAt: '2026-07-15T08:05:00.000Z',
  },
  {
    id: 'cls-xi-ipa-1',
    name: 'XI IPA 1',
    grade: 11,
    subject: 'Matematika Wajib',
    kkm: 76,
    createdAt: '2026-07-15T08:10:00.000Z',
  },
  {
    id: 'cls-xii-ipa-1',
    name: 'XII IPA 1',
    grade: 12,
    subject: 'Matematika Wajib',
    kkm: 78,
    createdAt: '2026-07-15T08:15:00.000Z',
  },
];

export const INITIAL_CONFIG: AssessmentConfig = {
  uhCountByGrade: {
    10: 3,
    11: 3,
    12: 3,
  },
  hasPTS: true,
  hasPAS: true,
  formula: '0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS',
  formulaByGrade: {
    10: '0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS',
    11: '0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS',
    12: '0.4 * RATA_UH + 0.3 * PTS + 0.3 * PAS',
  },
  kkm: 75,
  roundingMode: 'none',
  roundingModeByGrade: {
    10: 'none',
    11: 'none',
    12: 'none',
  },
  roundingDecimals: 0,
  roundingDecimalsByGrade: {
    10: 0,
    11: 0,
    12: 0,
  },
  uhTitlesByGrade: {
    10: { UH1: 'UH 1', UH2: 'UH 2', UH3: 'UH 3' },
    11: { UH1: 'UH 1', UH2: 'UH 2', UH3: 'UH 3' },
    12: { UH1: 'UH 1', UH2: 'UH 2', UH3: 'UH 3' },
  },
  regressionByGrade: {
    10: {
      UH1: { enabled: true, lowerBound: 75, upperBound: 94 },
      UH2: { enabled: true, lowerBound: 74, upperBound: 95 },
      UH3: { enabled: true, lowerBound: 75, upperBound: 96 },
      PTS: { enabled: true, lowerBound: 75, upperBound: 95 },
      PAS: { enabled: true, lowerBound: 75, upperBound: 96 },
    },
    11: {
      UH1: { enabled: true, lowerBound: 76, upperBound: 95 },
      UH2: { enabled: true, lowerBound: 76, upperBound: 95 },
      UH3: { enabled: true, lowerBound: 76, upperBound: 96 },
      PTS: { enabled: true, lowerBound: 76, upperBound: 95 },
      PAS: { enabled: true, lowerBound: 76, upperBound: 96 },
    },
    12: {
      UH1: { enabled: true, lowerBound: 78, upperBound: 96 },
      UH2: { enabled: true, lowerBound: 78, upperBound: 96 },
      UH3: { enabled: true, lowerBound: 78, upperBound: 97 },
      PTS: { enabled: true, lowerBound: 78, upperBound: 96 },
      PAS: { enabled: true, lowerBound: 78, upperBound: 97 },
    },
  },
};

export const INITIAL_STUDENTS: Student[] = [
  // Kelas 10 - X IPA 1
  {
    id: 'std-101',
    nis: '20261001',
    name: 'Aditya Pratama',
    classId: 'cls-x-ipa-1',
    scores: { UH1: 72, UH2: 78, UH3: 80, PTS: 74, PAS: 79, NILAI_SEBELUMNYA: 84 },
  },
  {
    id: 'std-102',
    nis: '20261002',
    name: 'Alya Rahmawati',
    classId: 'cls-x-ipa-1',
    scores: { UH1: 86, UH2: 90, UH3: 88, PTS: 84, PAS: 89, NILAI_SEBELUMNYA: 90 },
  },
  {
    id: 'std-103',
    nis: '20261003',
    name: 'Bagas Kurniawan',
    classId: 'cls-x-ipa-1',
    scores: { UH1: 48, UH2: 56, UH3: 60, PTS: 52, PAS: 58, NILAI_SEBELUMNYA: 81 },
  },
  {
    id: 'std-104',
    nis: '20261004',
    name: 'Citra Lestari',
    classId: 'cls-x-ipa-1',
    scores: { UH1: 66, UH2: 72, UH3: 74, PTS: 68, PAS: 71, NILAI_SEBELUMNYA: 83 },
  },
  {
    id: 'std-105',
    nis: '20261005',
    name: 'Dimas Saputra',
    classId: 'cls-x-ipa-1',
    scores: { UH1: 58, UH2: 64, UH3: 68, PTS: 62, PAS: 65, NILAI_SEBELUMNYA: 82 },
  },
  {
    id: 'std-106',
    nis: '20261006',
    name: 'Fadhila Nuraini',
    classId: 'cls-x-ipa-1',
    scores: { UH1: 82, UH2: 85, UH3: 91, PTS: 88, PAS: 92, NILAI_SEBELUMNYA: 91 },
  },
  // Kelas 10 - X IPA 2
  {
    id: 'std-201',
    nis: '20262001',
    name: 'Indra Wijaya',
    classId: 'cls-x-ipa-2',
    scores: { UH1: 54, UH2: 62, UH3: 65, PTS: 58, PAS: 64, NILAI_SEBELUMNYA: 79 },
  },
  {
    id: 'std-202',
    nis: '20262002',
    name: 'Keisha Azzahra',
    classId: 'cls-x-ipa-2',
    scores: { UH1: 88, UH2: 92, UH3: 94, PTS: 89, PAS: 93, NILAI_SEBELUMNYA: 93 },
  },
  {
    id: 'std-203',
    nis: '20262003',
    name: 'Lutfi Hakim',
    classId: 'cls-x-ipa-2',
    scores: { UH1: 64, UH2: 70, UH3: 72, PTS: 67, PAS: 73, NILAI_SEBELUMNYA: 84 },
  },
  {
    id: 'std-204',
    nis: '20262004',
    name: 'Nadia Putri Utami',
    classId: 'cls-x-ipa-2',
    scores: { UH1: 75, UH2: 79, UH3: 82, PTS: 76, PAS: 81, NILAI_SEBELUMNYA: 85 },
  },
  {
    id: 'std-205',
    nis: '20262005',
    name: 'Rafi Akbar',
    classId: 'cls-x-ipa-2',
    scores: { UH1: 45, UH2: 52, UH3: 58, PTS: 49, PAS: 55, NILAI_SEBELUMNYA: 78 },
  },
  // Kelas 11 - XI IPA 1
  {
    id: 'std-301',
    nis: '20251101',
    name: 'Bima Mahendra',
    classId: 'cls-xi-ipa-1',
    scores: { UH1: 68, UH2: 74, UH3: 77, PTS: 70, PAS: 76, NILAI_SEBELUMNYA: 84 },
  },
  {
    id: 'std-302',
    nis: '20251102',
    name: 'Clarissa Putri',
    classId: 'cls-xi-ipa-1',
    scores: { UH1: 84, UH2: 88, UH3: 90, PTS: 86, PAS: 91, NILAI_SEBELUMNYA: 92 },
  },
  {
    id: 'std-303',
    nis: '20251103',
    name: 'Danang Permana',
    classId: 'cls-xi-ipa-1',
    scores: { UH1: 52, UH2: 59, UH3: 63, PTS: 55, PAS: 60, NILAI_SEBELUMNYA: 80 },
  },
  {
    id: 'std-304',
    nis: '20251104',
    name: 'Erika Maharani',
    classId: 'cls-xi-ipa-1',
    scores: { UH1: 75, UH2: 79, UH3: 82, PTS: 78, PAS: 83, NILAI_SEBELUMNYA: 87 },
  },
  // Kelas 12 - XII IPA 1
  {
    id: 'std-401',
    nis: '20241201',
    name: 'Farhan Ramadhan',
    classId: 'cls-xii-ipa-1',
    scores: { UH1: 70, UH2: 76, UH3: 80, PTS: 74, PAS: 79, NILAI_SEBELUMNYA: 86 },
  },
  {
    id: 'std-402',
    nis: '20241202',
    name: 'Gita Kusuma',
    classId: 'cls-xii-ipa-1',
    scores: { UH1: 89, UH2: 91, UH3: 95, PTS: 90, PAS: 94, NILAI_SEBELUMNYA: 94 },
  },
  {
    id: 'std-403',
    nis: '20241203',
    name: 'Hendra Gunawan',
    classId: 'cls-xii-ipa-1',
    scores: { UH1: 56, UH2: 61, UH3: 65, PTS: 58, PAS: 64, NILAI_SEBELUMNYA: 82 },
  },
  {
    id: 'std-404',
    nis: '20241204',
    name: 'Intan Permatasari',
    classId: 'cls-xii-ipa-1',
    scores: { UH1: 79, UH2: 82, UH3: 85, PTS: 81, PAS: 86, NILAI_SEBELUMNYA: 88 },
  },
];
