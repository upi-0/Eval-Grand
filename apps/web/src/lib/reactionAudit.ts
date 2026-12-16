import type { ReactionAuditResult } from '../types/core';

const NORMATIVE_PHRASES = [
  'terima kasih',
  'sedang kami koordinasikan',
  'segera kami koordinasikan',
  'akan kami koordinasikan',
  'akan ditindaklanjuti',
  'laporan sudah kami terima',
  'mohon bersabar',
  'kami teruskan ke tim terkait',
  'dalam proses koordinasi',
];

const ACTION_VERBS = [
  'memperbaiki',
  'perbaikan',
  'menurunkan',
  'dikerahkan',
  'pengerahan',
  'normalisasi',
  'penambalan',
  'pengaspalan',
  'pembersihan',
  'mengganti',
  'evakuasi',
  'pemeriksaan',
  'penyelidikan',
  'registrasi',
  'inspeksi',
  'pemangkasan',
  'pompa',
  'patroli',
];

const SCHEDULE_CUES = [
  'hari ini',
  'besok',
  'pukul',
  'wib',
  'wita',
  'wit',
  'jam',
  'tanggal',
  'desember',
  'januari',
  'februari',
  'maret',
  'april',
  'mei',
  'juni',
  'juli',
  'agustus',
  'september',
  'oktober',
  'november',
  '2026',
  '2027',
  '24 jam',
  '48 jam',
  'target',
];

const PIC_CUES = [
  'pic',
  'regu',
  'unit',
  'tim ',
  'satgas',
  'upt',
  'bidang',
  'seksi',
  'satreskrim',
  'saber pungli',
  'inspektorat',
  'komandan',
  'koordinator',
  'no. reg',
  'nomor registrasi',
];

/**
 * Deterministic client-side simulator for Pilar 4 AI Reaction Quality Audit.
 * Flags generic/normative bureaucratic replies that omit concrete action,
 * schedule/timeframe, or responsible unit/PIC so the SLA clock stays active.
 */
export function auditOpdReaction(message: string): ReactionAuditResult {
  const normalized = (message || '').toLowerCase().trim();
  if (!normalized) {
    return {
      is_substantive: false,
      label: 'Respon Normatif — Butuh Rencana Aksi',
      missing_elements: ['Rencana aksi konkret', 'Jadwal/estimasi waktu', 'Unit pelaksana / PIC'],
      explanation: 'Balasan masih kosong. Cantumkan tindakan nyata, jadwal pelaksanaan, dan unit/PIC.',
    };
  }

  const hasAction = ACTION_VERBS.some((kw) => normalized.includes(kw));
  const hasSchedule = SCHEDULE_CUES.some((kw) => normalized.includes(kw)) || /\b\d{1,2}[:.]\d{2}\b/.test(normalized);
  const hasPic = PIC_CUES.some((kw) => normalized.includes(kw));
  const hasNormativeTemplate = NORMATIVE_PHRASES.some((kw) => normalized.includes(kw));

  const missing: string[] = [];
  if (!hasAction) missing.push('Rencana aksi konkret di lapangan');
  if (!hasSchedule) missing.push('Jadwal / estimasi waktu pelaksanaan');
  if (!hasPic) missing.push('Unit pelaksana / PIC yang bertanggung jawab');

  const isSubstantive =
    missing.length === 0 || (!hasNormativeTemplate && hasAction && (hasSchedule || hasPic) && normalized.length >= 65);

  if (isSubstantive) {
    return {
      is_substantive: true,
      label: 'Respon Substantif Terverifikasi',
      missing_elements: [],
      explanation:
        'Balasan memuat rencana tindakan operasional, jadwal/target waktu, dan penanggung jawab yang dapat diaudit publik.',
    };
  }

  return {
    is_substantive: false,
    label: 'Respon Normatif — Butuh Rencana Aksi',
    missing_elements: missing.length > 0 ? missing : ['Detail tindakan operasional terukur'],
    explanation:
      'Balasan terdeteksi bersifat normatif/template. Timer SLA publik tetap berjalan hingga instansi mencantumkan rencana aksi, jadwal, atau PIC.',
  };
}
