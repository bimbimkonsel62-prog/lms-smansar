export type UserRole = 'admin' | 'guru' | 'siswa';

export type ContentType = 'article' | 'video' | 'pdf' | 'quiz';

export type AttendanceStatus = 'Hadir' | 'Izin' | 'Sakit' | 'Alpha';

export type GenderCode = 'L' | 'P';

export interface UserAccount {
  uid: string;
  username?: string;
  email: string;
  displayName: string;
  role: UserRole;
  linkedNip?: string;
  linkedNis?: string;
  selectedClassCode?: string;
  mustChangePassword?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InstitutionSetting {
  title1: string;
  title2: string;
  title3: string;
  title4: string;
  schoolLogoData: string;
  dinasLogoData: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface EducationLevel {
  code: string;
  name: string;
  updatedAt?: unknown;
}

export interface Subject {
  code: string;
  name: string;
  updatedAt?: unknown;
}

export interface Classroom {
  code: string;
  name: string;
  levelCode: string;
  levelName: string;
  updatedAt?: unknown;
}

export interface Teacher {
  nip: string;
  name: string;
  title: string;
  accessPin?: string;
  updatedAt?: unknown;
}

export interface Student {
  nis: string;
  name: string;
  gender: GenderCode;
  classCode: string;
  className: string;
  updatedAt?: unknown;
}

export type QuizQuestionType = 'pg' | 'mcma' | 'uraian' | 'menjodohkan';

export interface MatchPair {
  left: string;
  right: string;
}

export interface QuizQuestion {
  id: string;
  type?: QuizQuestionType;
  prompt: string;
  options?: string[];
  correctIndex?: number;
  correctIndices?: number[];
  shortAnswerKey?: string;
  matchPairs?: MatchPair[];
}

export interface CbtAnswerEntry {
  questionId: string;
  type: QuizQuestionType;
  selectedIndex?: number;
  selectedIndices?: number[];
  textAnswer?: string;
  matches?: Record<number, string>;
}

export interface LearningContent {
  id: string;
  title: string;
  type: ContentType;
  classCode: string;
  subjectCode: string;
  subjectName: string;
  teacherNip: string;
  teacherName: string;
  authorUid: string;
  summary: string;
  articleBody?: string;
  mediaUrl?: string;
  fileName?: string;
  isAssignment: boolean;
  maxPoints: number;
  quizQuestions?: QuizQuestion[];
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  dueDate?: string;
  assignedDate?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Submission {
  id: string;
  contentId: string;
  contentTitle: string;
  contentType: ContentType;
  classCode: string;
  subjectName: string;
  studentNis: string;
  studentName: string;
  studentUid: string;
  answers?: Array<number | CbtAnswerEntry>;
  answerNote?: string;
  autoScore: number;
  rewardPoints: number;
  teacherFeedback?: string;
  status: 'submitted' | 'graded';
  submittedAt?: unknown;
  gradedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  date: string;
  classCode: string;
  subjectCode: string;
  studentNis: string;
  studentName: string;
  status: AttendanceStatus;
  note?: string;
  recordedByUid: string;
  teacherNip: string;
  updatedAt?: unknown;
}

// Validation helpers synchronized with supabase/schema.sql & Express server validation
export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const LMS_PARTICIPATION_REWARD_POINTS = 20;

export function sanitizeId(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40);
}

/**
 * Normalizes teacher NIP by removing any spaces, underscores, hyphens, and dots.
 * Produces canonical NIP without spaces or underscores (e.g. 198504122010011001).
 */
export function cleanNip(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/[\s_\-.]+/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 40);
}

/**
 * Normalizes student NIS by removing any spaces, underscores, hyphens, and dots.
 */
export function cleanNis(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/[\s_\-.]+/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 40);
}

export function clampText(raw: string, maxLength: number): string {
  return raw.trim().slice(0, maxLength);
}

export function parseClassCodes(raw?: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw).split(',')) {
    const clean = sanitizeId(part);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function serializeClassCodes(codes: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const code of codes) {
    const clean = sanitizeId(code);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.slice(0, 50).join(',');
}

export function getTodayDateInput(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isContentExpired(dueDate?: string | null, now = new Date()): boolean {
  if (!dueDate) return false;
  const trimmed = String(dueDate).trim();
  if (!trimmed) return false;
  let deadline: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    deadline = new Date(`${trimmed}T23:59:59`);
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) {
    deadline = new Date(trimmed);
  } else {
    deadline = new Date(trimmed);
  }
  if (Number.isNaN(deadline.getTime())) return false;
  return now.getTime() > deadline.getTime();
}

export function formatIndonesianDate(raw?: unknown): string {
  if (!raw) return '-';
  let date: Date;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      date = new Date(`${trimmed}T08:00:00`);
    } else {
      date = new Date(trimmed);
    }
  } else if (raw instanceof Date) {
    date = raw;
  } else {
    return '-';
  }
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatIndonesianDateTime(raw?: string | null): string {
  if (!raw) return 'Tanpa batas waktu';
  const trimmed = String(raw).trim();
  if (!trimmed) return 'Tanpa batas waktu';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${formatIndonesianDate(trimmed)}, 23:59`;
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return trimmed;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const DEFAULT_INSTITUTION: InstitutionSetting = {
  title1: 'PEMERINTAH PROVINSI JAWA TENGAH',
  title2: 'DINAS PENDIDIKAN DAN KEBUDAYAAN',
  title3: 'LMS SMANSAR',
  title4: 'SMA Negeri 1 Rembang · Tahun Ajaran 2026/2027',
  schoolLogoData: '/src/assets/images/logo_sekolah_default_1798621211536.jpg',
  dinasLogoData: '/src/assets/images/logo_dinas_default_1798621210863.jpg',
};
