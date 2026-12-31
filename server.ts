import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_INSTITUTION,
  clampText,
  cleanNip,
  cleanNis,
  isContentExpired,
  parseClassCodes,
  sanitizeId,
  serializeClassCodes,
  type AttendanceRecord,
  type CbtAnswerEntry,
  type Classroom,
  type EducationLevel,
  type InstitutionSetting,
  type LearningContent,
  type QuizQuestion,
  type QuizQuestionType,
  type Student,
  type Subject,
  type Submission,
  type Teacher,
  type UserAccount,
  type UserRole,
} from './src/types/lms.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_GURU_PASSWORD = 'guru123456*';
const DEFAULT_SISWA_PASSWORD = 'siswa123456*';
const SESSION_COOKIE_NAME = 'lms_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const ADMIN_INITIAL_PASSWORD = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : SUPABASE_SERVICE_ROLE_KEY
      ? crypto
          .createHmac('sha256', SUPABASE_SERVICE_ROLE_KEY)
          .update('lms-session-signing-key-v1')
          .digest('hex')
      : crypto.randomBytes(32).toString('hex');

let supabaseClient: SupabaseClient | null = null;
function getSupabase(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient;
}

function readSchemaSql(): string {
  const candidates = [
    path.resolve(__dirname, 'supabase', 'schema.sql'),
    path.resolve(process.cwd(), 'supabase', 'schema.sql'),
  ];
  for (const filePath of candidates) {
    try {
      return fs.readFileSync(filePath, 'utf8');
    } catch {
      // try next path
    }
  }
  return '';
}

// --- Password & Session Cryptography ---
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeTextMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

interface SessionPayload {
  uid: string;
  role: UserRole;
  exp: number;
}

function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!timingSafeTextMatch(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.role || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const key = pair.slice(0, idx).trim();
      const val = decodeURIComponent(pair.slice(idx + 1).trim());
      out[key] = val;
    }
  });
  return out;
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

// --- Row Mappers (snake_case DB <-> camelCase App Types) ---
interface DbUserRow {
  uid: string;
  username: string;
  email: string;
  display_name: string;
  role: UserRole;
  linked_nip: string;
  linked_nis: string;
  selected_class_code: string;
  password_hash: string;
  must_change_password: boolean;
  created_at?: string;
  updated_at?: string;
}

function mapUserAccount(row: DbUserRow): UserAccount {
  return {
    uid: row.uid,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    linkedNip: row.linked_nip || '',
    linkedNis: row.linked_nis || '',
    selectedClassCode: row.selected_class_code || '',
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInstitution(row: Record<string, unknown> | null): InstitutionSetting {
  if (!row) return DEFAULT_INSTITUTION;
  return {
    title1: String(row.title1 ?? DEFAULT_INSTITUTION.title1),
    title2: String(row.title2 ?? DEFAULT_INSTITUTION.title2),
    title3: String(row.title3 ?? DEFAULT_INSTITUTION.title3),
    title4: String(row.title4 ?? DEFAULT_INSTITUTION.title4),
    schoolLogoData: String(row.school_logo_data ?? DEFAULT_INSTITUTION.schoolLogoData),
    dinasLogoData: String(row.dinas_logo_data ?? DEFAULT_INSTITUTION.dinasLogoData),
    updatedBy: row.updated_by ? String(row.updated_by) : undefined,
    updatedAt: row.updated_at,
  };
}

function mapLevel(row: Record<string, unknown>): EducationLevel {
  return {
    code: String(row.code),
    name: String(row.name),
    updatedAt: row.updated_at,
  };
}

function mapSubject(row: Record<string, unknown>): Subject {
  return {
    code: String(row.code),
    name: String(row.name),
    updatedAt: row.updated_at,
  };
}

function mapClassroom(row: Record<string, unknown>): Classroom {
  return {
    code: String(row.code),
    name: String(row.name),
    levelCode: String(row.level_code ?? 'UMUM'),
    levelName: String(row.level_name ?? 'Umum'),
    updatedAt: row.updated_at,
  };
}

function mapTeacher(row: Record<string, unknown>): Teacher {
  return {
    nip: String(row.nip),
    name: String(row.name),
    title: String(row.title ?? ''),
    accessPin: row.access_pin ? String(row.access_pin) : '',
    updatedAt: row.updated_at,
  };
}

function mapStudent(row: Record<string, unknown>): Student {
  return {
    nis: String(row.nis),
    name: String(row.name),
    gender: row.gender === 'P' ? 'P' : 'L',
    classCode: String(row.class_code ?? 'UMUM'),
    className: String(row.class_name ?? 'Belum Ditentukan / Keluar'),
    updatedAt: row.updated_at,
  };
}

function extractDateWib(raw: unknown): string {
  if (!raw) return '';
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function normalizeQuizPayload(raw: unknown): {
  quizQuestions: QuizQuestion[];
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
} {
  if (Array.isArray(raw)) {
    return {
      quizQuestions: raw as QuizQuestion[],
      shuffleQuestions: false,
      shuffleOptions: false,
    };
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return {
      quizQuestions: Array.isArray(obj.questions) ? (obj.questions as QuizQuestion[]) : [],
      shuffleQuestions: Boolean(obj.shuffleQuestions),
      shuffleOptions: Boolean(obj.shuffleOptions),
    };
  }
  return { quizQuestions: [], shuffleQuestions: false, shuffleOptions: false };
}

function sanitizeQuizQuestions(raw: unknown): QuizQuestion[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set<QuizQuestionType>(['pg', 'mcma', 'uraian', 'menjodohkan']);
  return raw
    .slice(0, 100)
    .map((entry, idx): QuizQuestion | null => {
      const q = (entry ?? {}) as Record<string, unknown>;
      const qType: QuizQuestionType = validTypes.has(q.type as QuizQuestionType)
        ? (q.type as QuizQuestionType)
        : 'pg';
      const prompt = clampText(String(q.prompt ?? ''), 2000);
      if (!prompt) return null;
      const id = sanitizeId(String(q.id || `q_${idx + 1}`)) || `q_${idx + 1}`;
      if (qType === 'uraian') {
        return {
          id,
          type: 'uraian' as const,
          prompt,
          shortAnswerKey: clampText(String(q.shortAnswerKey ?? ''), 1000),
        };
      }
      if (qType === 'menjodohkan') {
        const pairs = Array.isArray(q.matchPairs)
          ? q.matchPairs
              .slice(0, 10)
              .map((p) => {
                const pair = (p ?? {}) as Record<string, unknown>;
                return {
                  left: clampText(String(pair.left ?? ''), 400),
                  right: clampText(String(pair.right ?? ''), 400),
                };
              })
              .filter((p) => p.left && p.right)
          : [];
        if (pairs.length < 1) return null;
        return {
          id,
          type: 'menjodohkan' as const,
          prompt,
          matchPairs: pairs,
        };
      }
      const options = Array.isArray(q.options)
        ? q.options.slice(0, 5).map((opt) => clampText(String(opt ?? ''), 500))
        : ['', '', '', ''];
      if (qType === 'mcma') {
        const correctIndices = Array.isArray(q.correctIndices)
          ? Array.from(
              new Set(
                q.correctIndices
                  .map((v) => Number(v))
                  .filter((n) => Number.isInteger(n) && n >= 0 && n < options.length)
              )
            ).sort((a, b) => a - b)
          : [0];
        return {
          id,
          type: 'mcma' as const,
          prompt,
          options,
          correctIndices: correctIndices.length > 0 ? correctIndices : [0],
        };
      }
      const rawIdx = Number(q.correctIndex);
      const correctIndex =
        Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < options.length ? rawIdx : 0;
      return {
        id,
        type: 'pg' as const,
        prompt,
        options,
        correctIndex,
      };
    })
    .filter((item): item is QuizQuestion => item !== null);
}

function normalizeAnswerText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '');
}

function calculateCbtAutoScore(
  questions: QuizQuestion[],
  answers: Array<number | CbtAnswerEntry>
): { autoScore: number; earnedRatio: number; totalAutoGradable: number } {
  if (!questions.length) {
    return { autoScore: 0, earnedRatio: 0, totalAutoGradable: 0 };
  }

  const byQuestionId = new Map<string, CbtAnswerEntry>();
  answers.forEach((raw) => {
    if (raw && typeof raw === 'object' && raw.questionId) {
      byQuestionId.set(raw.questionId, raw);
    }
  });

  let earnedCount = 0;
  let totalAutoGradable = 0;

  questions.forEach((q, idx) => {
    const qType: QuizQuestionType =
      q.type === 'mcma' || q.type === 'uraian' || q.type === 'menjodohkan' || q.type === 'pg'
        ? q.type
        : 'pg';
    const entry = byQuestionId.get(q.id);
    const legacyNum = typeof answers[idx] === 'number' ? (answers[idx] as number) : undefined;

    if (qType === 'pg') {
      if (typeof q.correctIndex !== 'number') return;
      totalAutoGradable += 1;
      const chosen =
        typeof entry?.selectedIndex === 'number' ? entry.selectedIndex : legacyNum;
      if (typeof chosen === 'number' && chosen === q.correctIndex) {
        earnedCount += 1;
      }
      return;
    }

    if (qType === 'mcma') {
      const expected = Array.from(new Set(q.correctIndices ?? [])).sort((a, b) => a - b);
      if (expected.length === 0) return;
      totalAutoGradable += 1;
      const chosen = Array.from(new Set(entry?.selectedIndices ?? [])).sort((a, b) => a - b);
      if (
        chosen.length === expected.length &&
        chosen.every((val, i) => val === expected[i])
      ) {
        earnedCount += 1;
      }
      return;
    }

    if (qType === 'uraian') {
      const acceptedKeys = String(q.shortAnswerKey ?? '')
        .split('|')
        .map((k) => normalizeAnswerText(k))
        .filter((k) => k.length > 0);
      if (acceptedKeys.length === 0) return;
      totalAutoGradable += 1;
      const chosen = normalizeAnswerText(String(entry?.textAnswer ?? ''));
      if (chosen && acceptedKeys.includes(chosen)) {
        earnedCount += 1;
      }
      return;
    }

    if (qType === 'menjodohkan') {
      const pairs = (q.matchPairs ?? []).filter((p) => p.left.trim() && p.right.trim());
      if (pairs.length === 0) return;
      totalAutoGradable += pairs.length;
      const matches = entry?.matches ?? {};
      pairs.forEach((p, pIdx) => {
        const chosen = normalizeAnswerText(String(matches[pIdx] ?? ''));
        if (chosen && chosen === normalizeAnswerText(p.right)) {
          earnedCount += 1;
        }
      });
    }
  });

  return {
    autoScore: earnedCount,
    earnedRatio: earnedCount,
    totalAutoGradable,
  };
}

function reconcileSubmissionScores(
  submissions: Submission[],
  contents: LearningContent[]
): Submission[] {
  const contentById = new Map<string, LearningContent>();
  contents.forEach((c) => contentById.set(c.id, c));
  return submissions.map((sub) => {
    const content = contentById.get(sub.contentId);
    if (!content || content.type !== 'quiz' || !content.quizQuestions?.length) {
      return sub.autoScore !== 0 ? { ...sub, autoScore: 0 } : sub;
    }
    const graded = calculateCbtAutoScore(content.quizQuestions, sub.answers ?? []);
    return sub.autoScore !== graded.autoScore ? { ...sub, autoScore: graded.autoScore } : sub;
  });
}

function mapContent(row: Record<string, unknown>): LearningContent {
  const quiz = normalizeQuizPayload(row.quiz_questions);
  return {
    id: String(row.id),
    title: String(row.title),
    type: (row.type as LearningContent['type']) || 'article',
    classCode: String(row.class_code),
    subjectCode: String(row.subject_code),
    subjectName: String(row.subject_name),
    teacherNip: String(row.teacher_nip),
    teacherName: String(row.teacher_name),
    authorUid: String(row.author_uid),
    summary: String(row.summary),
    articleBody: row.article_body ? String(row.article_body) : '',
    mediaUrl: row.media_url ? String(row.media_url) : '',
    fileName: row.file_name ? String(row.file_name) : '',
    isAssignment: Boolean(row.is_assignment),
    maxPoints: Number(row.max_points ?? 100),
    quizQuestions: quiz.quizQuestions,
    shuffleQuestions: quiz.shuffleQuestions,
    shuffleOptions: quiz.shuffleOptions,
    dueDate: row.due_date ? String(row.due_date) : '',
    assignedDate: extractDateWib(row.created_at),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSubmission(row: Record<string, unknown>): Submission {
  return {
    id: String(row.id),
    contentId: String(row.content_id),
    contentTitle: String(row.content_title),
    contentType: (row.content_type as Submission['contentType']) || 'article',
    classCode: String(row.class_code),
    subjectName: String(row.subject_name),
    studentNis: String(row.student_nis),
    studentName: String(row.student_name),
    studentUid: String(row.student_uid),
    answers: Array.isArray(row.answers) ? (row.answers as Array<number | CbtAnswerEntry>) : [],
    answerNote: row.answer_note ? String(row.answer_note) : '',
    autoScore: Number(row.auto_score ?? 0),
    rewardPoints: Number(row.reward_points ?? 0),
    teacherFeedback: row.teacher_feedback ? String(row.teacher_feedback) : '',
    status: row.status === 'graded' ? 'graded' : 'submitted',
    submittedAt: row.submitted_at,
    gradedAt: row.graded_at,
  };
}

function mapAttendance(row: Record<string, unknown>): AttendanceRecord {
  return {
    id: String(row.id),
    date: String(row.date),
    classCode: String(row.class_code),
    subjectCode: String(row.subject_code),
    studentNis: String(row.student_nis),
    studentName: String(row.student_name),
    status: (row.status as AttendanceRecord['status']) || 'Hadir',
    note: row.note ? String(row.note) : '',
    recordedByUid: String(row.recorded_by_uid),
    teacherNip: String(row.teacher_nip),
    updatedAt: row.updated_at,
  };
}

async function fetchAllRows<T = Record<string, unknown>>(
  sb: SupabaseClient,
  table: string,
  opts?: {
    select?: string;
    eq?: Array<[string, string]>;
    in?: Array<[string, string[]]>;
    order?: { column: string; ascending: boolean };
    maxRows?: number;
  }
): Promise<T[]> {
  if (opts?.in) {
    for (const [, vals] of opts.in) {
      if (vals.length === 0) return [];
    }
  }
  const pageSize = 1000;
  const maxRows = opts?.maxRows ?? 20000;
  const results: T[] = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    let q = sb.from(table).select(opts?.select ?? '*').range(offset, offset + pageSize - 1);
    if (opts?.eq) {
      for (const [col, val] of opts.eq) {
        q = q.eq(col, val);
      }
    }
    if (opts?.in) {
      for (const [col, vals] of opts.in) {
        q = q.in(col, vals);
      }
    }
    if (opts?.order) {
      q = q.order(opts.order.column, { ascending: opts.order.ascending });
    }
    const { data, error } = await q;
    if (error) throw error;
    const rows = (data ?? []) as T[];
    results.push(...rows);
    if (rows.length < pageSize) break;
  }
  return results;
}

/**
 * Automatically synchronizes and cleans teacher NIP format and corresponding user accounts.
 * - Normalizes teacher NIPs in master data by removing spaces, underscores, and hyphens.
 * - Deduplicates user accounts in lms_users so that each teacher only has ONE canonical account (guru_<cleanNip>).
 * - Synchronizes display_name in lms_users directly from Master Guru.
 * - Removes invalid duplicate entries that have underscores.
 */
async function reconcileTeacherNipsAndUsers(sb: SupabaseClient): Promise<{
  cleanedTeachers: number;
  deduplicatedUsers: number;
  updatedUsers: number;
  totalTeachers: number;
}> {
  let cleanedTeachers = 0;
  let deduplicatedUsers = 0;
  let updatedUsers = 0;

  try {
    // 1. Fetch all teachers from master data
    const teacherRows = await fetchAllRows<Record<string, unknown>>(sb, 'teachers');
    const teachersMap = new Map<string, { nip: string; name: string; title: string; accessPin: string }>();

    for (const row of teacherRows) {
      const origNip = String(row.nip ?? '');
      const canonicalNip = cleanNip(origNip);
      if (!canonicalNip) continue;

      const teacherObj = {
        nip: canonicalNip,
        name: clampText(String(row.name ?? ''), 120) || canonicalNip,
        title: clampText(String(row.title ?? ''), 64),
        accessPin: clampText(String(row.access_pin ?? ''), 32),
      };

      if (origNip !== canonicalNip) {
        cleanedTeachers += 1;
        await sb.from('teachers').upsert({
          nip: canonicalNip,
          name: teacherObj.name,
          title: teacherObj.title,
          access_pin: teacherObj.accessPin,
          updated_at: new Date().toISOString(),
        });
        await sb.from('teachers').delete().eq('nip', origNip);

        // Update referencing foreign keys
        await sb.from('contents').update({ teacher_nip: canonicalNip }).eq('teacher_nip', origNip);
        await sb.from('attendance').update({ teacher_nip: canonicalNip }).eq('teacher_nip', origNip);
      }

      teachersMap.set(canonicalNip, teacherObj);
    }

    // 2. Fetch all guru users from lms_users
    const userRows = await fetchAllRows<DbUserRow>(sb, 'lms_users', {
      eq: [['role', 'guru']],
    });

    // Group guru accounts by canonical clean NIP
    const grouped = new Map<string, DbUserRow[]>();
    for (const u of userRows) {
      const rawNip = u.linked_nip || u.username.replace(/^guru_/i, '');
      const canonNip = cleanNip(rawNip);
      if (!canonNip) continue;
      const list = grouped.get(canonNip) || [];
      list.push(u);
      grouped.set(canonNip, list);
    }

    // 3. For each teacher's accounts in lms_users
    for (const [canonNip, accounts] of grouped.entries()) {
      const teacherInfo = teachersMap.get(canonNip);
      const targetDisplayName = teacherInfo?.name || accounts[0]?.display_name || canonNip;
      const targetUsername = `guru_${canonNip.toLowerCase()}`;
      const targetUid = `guru_${canonNip.toLowerCase()}`;
      const targetEmail = `${targetUsername}@nusantaralms.local`;

      // Prioritize active/custom password account: must_change_password === false first,
      // then account whose username already equals targetUsername, then newest updated_at
      accounts.sort((a, b) => {
        if (!a.must_change_password && b.must_change_password) return -1;
        if (a.must_change_password && !b.must_change_password) return 1;
        if (a.username === targetUsername && b.username !== targetUsername) return -1;
        if (a.username !== targetUsername && b.username === targetUsername) return 1;
        return new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime();
      });

      const primary = accounts[0];
      const duplicates = accounts.slice(1);

      // Delete duplicate accounts
      for (const dup of duplicates) {
        await sb.from('lms_users').delete().eq('uid', dup.uid);
        deduplicatedUsers += 1;
      }

      // Check if primary account needs canonical normalization
      const needsUpdate =
        primary.username !== targetUsername ||
        primary.linked_nip !== canonNip ||
        primary.display_name !== targetDisplayName ||
        primary.email !== targetEmail;

      if (needsUpdate) {
        if (primary.uid === targetUid) {
          await sb
            .from('lms_users')
            .update({
              username: targetUsername,
              email: targetEmail,
              display_name: targetDisplayName,
              linked_nip: canonNip,
              updated_at: new Date().toISOString(),
            })
            .eq('uid', primary.uid);
        } else {
          // If the old primary UID had underscores or differed from targetUid
          await sb.from('lms_users').upsert({
            uid: targetUid,
            username: targetUsername,
            email: targetEmail,
            display_name: targetDisplayName,
            role: 'guru',
            linked_nip: canonNip,
            linked_nis: '',
            selected_class_code: primary.selected_class_code || '',
            password_hash: primary.password_hash,
            must_change_password: primary.must_change_password,
            created_at: primary.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
          await sb.from('lms_users').delete().eq('uid', primary.uid);
        }
        updatedUsers += 1;
      }
    }

    return {
      cleanedTeachers,
      deduplicatedUsers,
      updatedUsers,
      totalTeachers: teachersMap.size,
    };
  } catch (err) {
    console.error('Error reconciling teacher NIPs and user accounts:', err);
    return { cleanedTeachers, deduplicatedUsers, updatedUsers, totalTeachers: 0 };
  }
}

interface AuthedRequest extends Request {
  userAccount?: UserAccount;
  supabase?: SupabaseClient;
}

function checkCsrfForCookieMutation(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

async function requireSupabase(req: AuthedRequest, res: Response, next: NextFunction) {
  const sb = getSupabase();
  if (!sb) {
    res.status(503).json({
      error:
        'Database Supabase belum dikonfigurasi. Tambahkan SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY pada Secrets.',
    });
    return;
  }
  req.supabase = sb;
  next();
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const sb = req.supabase;
  if (!sb) {
    res.status(503).json({ error: 'Database Supabase belum dikonfigurasi.' });
    return;
  }
  if (!checkCsrfForCookieMutation(req)) {
    res.status(403).json({ error: 'Permintaan tidak valid (verifikasi origin gagal).' });
    return;
  }

  let token = '';
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }
  if (!token) {
    const cookies = parseCookies(req.headers.cookie);
    token = cookies[SESSION_COOKIE_NAME] || '';
  }

  const payload = token ? verifySessionToken(token) : null;
  if (!payload) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Sesi berakhir atau belum login. Silakan masuk kembali.' });
    return;
  }

  const { data: userRow, error } = await sb
    .from('lms_users')
    .select('*')
    .eq('uid', payload.uid)
    .maybeSingle();

  if (error || !userRow) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Akun pengguna tidak ditemukan atau telah dicabut.' });
    return;
  }

  req.userAccount = mapUserAccount(userRow as DbUserRow);
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.userAccount || !roles.includes(req.userAccount.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk tindakan ini.' });
      return;
    }
    next();
  };
}

function formatSupabaseError(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '');
    if (msg.includes('relation') && msg.includes('does not exist')) {
      return 'Tabel Supabase belum dibuat. Jalankan skrip supabase/schema.sql di SQL Editor Dashboard Supabase Anda.';
    }
    return msg;
  }
  return 'Terjadi kesalahan pada server Supabase.';
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // --- Health & Setup Status ---
  app.get('/api/auth/status', async (_req: Request, res: Response) => {
    const sb = getSupabase();
    if (!sb) {
      res.json({
        configured: false,
        schemaReady: false,
        adminClaimed: false,
        adminEnvConfigured: Boolean(ADMIN_INITIAL_PASSWORD),
        institution: DEFAULT_INSTITUTION,
        schemaSql: readSchemaSql(),
      });
      return;
    }

    try {
      const { data: instRow, error: instErr } = await sb
        .from('institution_settings')
        .select('*')
        .eq('id', 'institution')
        .maybeSingle();

      if (instErr) {
        const msg = String(instErr.message || '');
        const code = String((instErr as { code?: string }).code || '');
        const isMissingTable =
          code === 'PGRST205' ||
          code === '42P01' ||
          msg.includes('does not exist') ||
          msg.includes('Could not find the table');

        if (isMissingTable) {
          res.json({
            configured: true,
            schemaReady: false,
            adminClaimed: false,
            adminEnvConfigured: Boolean(ADMIN_INITIAL_PASSWORD),
            institution: DEFAULT_INSTITUTION,
            schemaSql: readSchemaSql(),
          });
          return;
        }

        res.status(500).json({
          configured: true,
          schemaReady: false,
          adminClaimed: false,
          adminEnvConfigured: Boolean(ADMIN_INITIAL_PASSWORD),
          institution: DEFAULT_INSTITUTION,
          schemaSql: readSchemaSql(),
          error: formatSupabaseError(instErr),
        });
        return;
      }

      const { data: adminRows } = await sb
        .from('lms_users')
        .select('uid')
        .eq('role', 'admin')
        .limit(1);

      res.json({
        configured: true,
        schemaReady: true,
        adminClaimed: Boolean((adminRows && adminRows.length > 0) || ADMIN_INITIAL_PASSWORD),
        adminEnvConfigured: Boolean(ADMIN_INITIAL_PASSWORD),
        institution: mapInstitution((instRow as Record<string, unknown>) ?? null),
      });
    } catch (err) {
      res.status(500).json({
        configured: true,
        schemaReady: false,
        adminClaimed: false,
        adminEnvConfigured: Boolean(ADMIN_INITIAL_PASSWORD),
        institution: DEFAULT_INSTITUTION,
        schemaSql: readSchemaSql(),
        error: formatSupabaseError(err),
      });
    }
  });

  // --- First-Run Admin Claim (only when no admin exists and no env override) ---
  app.post('/api/auth/setup-admin', requireSupabase, async (req: AuthedRequest, res: Response) => {
    if (!checkCsrfForCookieMutation(req)) {
      res.status(403).json({ error: 'Permintaan ditolak.' });
      return;
    }
    const sb = req.supabase!;
    if (ADMIN_INITIAL_PASSWORD) {
      res.status(403).json({ error: 'Password Admin sudah dikonfigurasi melalui Secrets server.' });
      return;
    }
    const password = String(req.body?.password ?? '');
    if (password.length < 6) {
      res.status(400).json({ error: 'Password Admin minimal 6 karakter.' });
      return;
    }

    try {
      const { data: existingAdmin } = await sb
        .from('lms_users')
        .select('uid')
        .eq('role', 'admin')
        .limit(1);

      if (existingAdmin && existingAdmin.length > 0) {
        res.status(403).json({ error: 'Akun Admin sudah pernah diaktifkan. Silakan masuk via Login.' });
        return;
      }

      const uid = `admin_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const passwordHash = hashPassword(password);
      const { data: created, error } = await sb
        .from('lms_users')
        .insert({
          uid,
          username: 'admin',
          email: 'admin@nusantaralms.local',
          display_name: 'Administrator LMS',
          role: 'admin',
          linked_nip: '',
          linked_nis: '',
          selected_class_code: '',
          password_hash: passwordHash,
          must_change_password: false,
        })
        .select('*')
        .single();

      if (error) {
        res.status(409).json({ error: formatSupabaseError(error) });
        return;
      }

      const user = mapUserAccount(created as DbUserRow);
      const token = signSessionToken({ uid: user.uid, role: 'admin', exp: Date.now() + SESSION_TTL_MS });
      setSessionCookie(res, token);
      res.json({ token, user });
    } catch (err) {
      res.status(500).json({ error: formatSupabaseError(err) });
    }
  });

  // --- Standard Login (Admin, Guru, Siswa) ---
  app.post('/api/auth/login', requireSupabase, async (req: AuthedRequest, res: Response) => {
    const sb = req.supabase!;
    const role = req.body?.role as UserRole;
    const rawUsername = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');

    if (!['admin', 'guru', 'siswa'].includes(role)) {
      res.status(400).json({ error: 'Peran login tidak valid.' });
      return;
    }
    if (!rawUsername || password.length < 6) {
      res.status(400).json({ error: 'Username dan Password (min. 6 karakter) wajib diisi.' });
      return;
    }

    try {
      if (role === 'admin') {
        const lowerUser = rawUsername.toLowerCase();
        if (lowerUser !== 'admin' && !lowerUser.includes('@')) {
          res.status(401).json({ error: 'Username Admin harus "admin" atau email Admin terdaftar.' });
          return;
        }

        const { data: adminRows } = await sb
          .from('lms_users')
          .select('*')
          .eq('role', 'admin')
          .limit(1);
        const adminRow = (adminRows?.[0] as DbUserRow | undefined) ?? null;

        let authenticatedRow: DbUserRow | null = null;
        if (adminRow && verifyPassword(password, adminRow.password_hash)) {
          authenticatedRow = adminRow;
        } else if (ADMIN_INITIAL_PASSWORD && timingSafeTextMatch(password, ADMIN_INITIAL_PASSWORD)) {
          if (adminRow) {
            authenticatedRow = adminRow;
          } else {
            const uid = `admin_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
            const { data: created, error } = await sb
              .from('lms_users')
              .insert({
                uid,
                username: 'admin',
                email: lowerUser.includes('@') ? lowerUser : 'admin@nusantaralms.local',
                display_name: 'Administrator LMS',
                role: 'admin',
                linked_nip: '',
                linked_nis: '',
                selected_class_code: '',
                password_hash: hashPassword(password),
                must_change_password: false,
              })
              .select('*')
              .single();
            if (error) throw error;
            authenticatedRow = created as DbUserRow;
          }
        }

        if (!authenticatedRow) {
          res.status(401).json({
            error: adminRow
              ? 'Username atau Password Admin tidak cocok.'
              : 'Password Admin belum diatur. Buat Password Admin pertama kali di bawah.',
          });
          return;
        }

        const user = mapUserAccount(authenticatedRow);
        const token = signSessionToken({ uid: user.uid, role: 'admin', exp: Date.now() + SESSION_TTL_MS });
        setSessionCookie(res, token);
        res.json({ token, user });
        return;
      }

      // Guru or Siswa login via NIP / NIS
      const cleanCode = role === 'guru' ? cleanNip(rawUsername) : cleanNis(rawUsername);
      if (!cleanCode) {
        res.status(400).json({ error: 'Masukkan NIP / NIS yang valid.' });
        return;
      }
      const accountUsername = `${role}_${cleanCode.toLowerCase()}`;

      let { data: existingUser } = await sb
        .from('lms_users')
        .select('*')
        .eq('username', accountUsername)
        .maybeSingle();

      if (!existingUser && role === 'guru') {
        const { data: byNip } = await sb
          .from('lms_users')
          .select('*')
          .eq('linked_nip', cleanCode)
          .maybeSingle();
        if (byNip) existingUser = byNip;
      }

      if (existingUser) {
        const row = existingUser as DbUserRow;
        if (!verifyPassword(password, row.password_hash)) {
          res.status(401).json({
            error: row.must_change_password
              ? `Username atau Password tidak cocok. Password standar awal: ${
                  role === 'guru' ? DEFAULT_GURU_PASSWORD : DEFAULT_SISWA_PASSWORD
                }.`
              : `Password tidak cocok untuk ${role === 'guru' ? 'NIP' : 'NIS'} "${cleanCode}".`,
          });
          return;
        }

        const user = mapUserAccount(row);
        const token = signSessionToken({ uid: user.uid, role: user.role, exp: Date.now() + SESSION_TTL_MS });
        setSessionCookie(res, token);
        res.json({ token, user });
        return;
      }

      // Auto-activate first-time login when password matches standardized default
      const matchesDefault =
        (role === 'guru' && password === DEFAULT_GURU_PASSWORD) ||
        (role === 'siswa' && password === DEFAULT_SISWA_PASSWORD);

      if (!matchesDefault) {
        res.status(401).json({
          error: `Akun belum aktif. Gunakan password standar "${
            role === 'guru' ? DEFAULT_GURU_PASSWORD : DEFAULT_SISWA_PASSWORD
          }" untuk masuk perdana atau buka mode Aktivasi Akun Baru.`,
        });
        return;
      }

      if (role === 'guru') {
        const { data: teacherRow } = await sb
          .from('teachers')
          .select('*')
          .eq('nip', cleanCode)
          .maybeSingle();
        if (!teacherRow) {
          res.status(404).json({ error: `NIP "${cleanCode}" belum terdaftar di Master Guru. Hubungi Admin.` });
          return;
        }
        const uid = `guru_${cleanCode.toLowerCase()}`;
        const { data: created, error } = await sb
          .from('lms_users')
          .insert({
            uid,
            username: accountUsername,
            email: `${accountUsername}@nusantaralms.local`,
            display_name: String(teacherRow.name),
            role: 'guru',
            linked_nip: cleanCode,
            linked_nis: '',
            selected_class_code: '',
            password_hash: hashPassword(password),
            must_change_password: true,
          })
          .select('*')
          .single();
        if (error) throw error;
        const user = mapUserAccount(created as DbUserRow);
        const token = signSessionToken({ uid: user.uid, role: 'guru', exp: Date.now() + SESSION_TTL_MS });
        setSessionCookie(res, token);
        res.json({ token, user });
        return;
      } else {
        const { data: studentRow } = await sb
          .from('students')
          .select('*')
          .eq('nis', cleanCode)
          .maybeSingle();
        if (!studentRow) {
          res.status(404).json({ error: `NIS "${cleanCode}" belum terdaftar di Master Siswa. Hubungi Admin.` });
          return;
        }
        const uid = `siswa_${cleanCode.toLowerCase()}`;
        const { data: created, error } = await sb
          .from('lms_users')
          .insert({
            uid,
            username: accountUsername,
            email: `${accountUsername}@nusantaralms.local`,
            display_name: String(studentRow.name),
            role: 'siswa',
            linked_nip: '',
            linked_nis: cleanCode,
            selected_class_code: String(studentRow.class_code || ''),
            password_hash: hashPassword(password),
            must_change_password: true,
          })
          .select('*')
          .single();
        if (error) throw error;
        const user = mapUserAccount(created as DbUserRow);
        const token = signSessionToken({ uid: user.uid, role: 'siswa', exp: Date.now() + SESSION_TTL_MS });
        setSessionCookie(res, token);
        res.json({ token, user });
        return;
      }
    } catch (err) {
      res.status(500).json({ error: formatSupabaseError(err) });
    }
  });

  // --- Self-Service Account Activation (Guru/Siswa choosing custom password) ---
  app.post('/api/auth/activate', requireSupabase, async (req: AuthedRequest, res: Response) => {
    const sb = req.supabase!;
    const role = req.body?.role;
    const cleanCode = role === 'guru' ? cleanNip(String(req.body?.code ?? '')) : cleanNis(String(req.body?.code ?? ''));
    const password = String(req.body?.password ?? '');
    const accessPin = String(req.body?.accessPin ?? '').trim();

    if (role !== 'guru' && role !== 'siswa') {
      res.status(400).json({ error: 'Peran aktivasi harus Guru atau Siswa.' });
      return;
    }
    if (!cleanCode) {
      res.status(400).json({ error: `Masukkan ${role === 'guru' ? 'NIP' : 'NIS'} yang valid.` });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }

    const accountUsername = `${role}_${cleanCode.toLowerCase()}`;
    try {
      const { data: existingUser } = await sb
        .from('lms_users')
        .select('uid')
        .eq('username', accountUsername)
        .maybeSingle();

      if (existingUser) {
        if (role === 'guru') {
          const { data: teacherRow } = await sb
            .from('teachers')
            .select('*')
            .eq('nip', cleanCode)
            .maybeSingle();
          if (!teacherRow) {
            res.status(404).json({ error: `NIP "${cleanCode}" belum terdaftar di Master Guru.` });
            return;
          }
          if (teacherRow.access_pin && String(teacherRow.access_pin) !== accessPin) {
            res.status(403).json({ error: 'PIN Verifikasi Guru tidak sesuai.' });
            return;
          }
          const { data: updated, error } = await sb
            .from('lms_users')
            .update({
              password_hash: hashPassword(password),
              must_change_password: false,
              updated_at: new Date().toISOString(),
            })
            .eq('username', accountUsername)
            .select('*')
            .single();
          if (error) throw error;
          const user = mapUserAccount(updated as DbUserRow);
          const token = signSessionToken({ uid: user.uid, role: 'guru', exp: Date.now() + SESSION_TTL_MS });
          setSessionCookie(res, token);
          res.json({ token, user, reset: true });
          return;
        } else {
          const { data: studentRow } = await sb
            .from('students')
            .select('*')
            .eq('nis', cleanCode)
            .maybeSingle();
          if (!studentRow) {
            res.status(404).json({ error: `NIS "${cleanCode}" belum terdaftar di Master Siswa.` });
            return;
          }
          const { data: updated, error } = await sb
            .from('lms_users')
            .update({
              password_hash: hashPassword(password),
              must_change_password: false,
              updated_at: new Date().toISOString(),
            })
            .eq('username', accountUsername)
            .select('*')
            .single();
          if (error) throw error;
          const user = mapUserAccount(updated as DbUserRow);
          const token = signSessionToken({ uid: user.uid, role: 'siswa', exp: Date.now() + SESSION_TTL_MS });
          setSessionCookie(res, token);
          res.json({ token, user, reset: true });
          return;
        }
      }

      if (role === 'guru') {
        const { data: teacherRow } = await sb
          .from('teachers')
          .select('*')
          .eq('nip', cleanCode)
          .maybeSingle();
        if (!teacherRow) {
          res.status(404).json({ error: `NIP "${cleanCode}" belum terdaftar di Master Guru.` });
          return;
        }
        if (teacherRow.access_pin && String(teacherRow.access_pin) !== accessPin) {
          res.status(403).json({ error: 'PIN Verifikasi Guru tidak sesuai.' });
          return;
        }
        const uid = `guru_${cleanCode.toLowerCase()}`;
        const { data: created, error } = await sb
          .from('lms_users')
          .insert({
            uid,
            username: accountUsername,
            email: `${accountUsername}@nusantaralms.local`,
            display_name: String(teacherRow.name),
            role: 'guru',
            linked_nip: cleanCode,
            linked_nis: '',
            selected_class_code: '',
            password_hash: hashPassword(password),
            must_change_password: false,
          })
          .select('*')
          .single();
        if (error) throw error;
        const user = mapUserAccount(created as DbUserRow);
        const token = signSessionToken({ uid: user.uid, role: 'guru', exp: Date.now() + SESSION_TTL_MS });
        setSessionCookie(res, token);
        res.json({ token, user });
      } else {
        const { data: studentRow } = await sb
          .from('students')
          .select('*')
          .eq('nis', cleanCode)
          .maybeSingle();
        if (!studentRow) {
          res.status(404).json({ error: `NIS "${cleanCode}" belum terdaftar di Master Siswa.` });
          return;
        }
        const uid = `siswa_${cleanCode.toLowerCase()}`;
        const { data: created, error } = await sb
          .from('lms_users')
          .insert({
            uid,
            username: accountUsername,
            email: `${accountUsername}@nusantaralms.local`,
            display_name: String(studentRow.name),
            role: 'siswa',
            linked_nip: '',
            linked_nis: cleanCode,
            selected_class_code: String(studentRow.class_code || ''),
            password_hash: hashPassword(password),
            must_change_password: false,
          })
          .select('*')
          .single();
        if (error) throw error;
        const user = mapUserAccount(created as DbUserRow);
        const token = signSessionToken({ uid: user.uid, role: 'siswa', exp: Date.now() + SESSION_TTL_MS });
        setSessionCookie(res, token);
        res.json({ token, user });
      }
    } catch (err) {
      res.status(500).json({ error: formatSupabaseError(err) });
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireSupabase, requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ user: req.userAccount });
  });

  app.post(
    '/api/auth/change-password',
    requireSupabase,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const user = req.userAccount!;
      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');

      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }
      if (
        user.mustChangePassword &&
        (newPassword === DEFAULT_GURU_PASSWORD || newPassword === DEFAULT_SISWA_PASSWORD)
      ) {
        res.status(400).json({
          error: 'Harap gunakan password pribadi yang baru, bukan password bawaan (default).',
        });
        return;
      }

      try {
        if (!user.mustChangePassword) {
          if (!currentPassword) {
            res.status(400).json({ error: 'Masukkan password saat ini untuk verifikasi.' });
            return;
          }
          const { data: fullRow } = await sb
            .from('lms_users')
            .select('password_hash')
            .eq('uid', user.uid)
            .single();
          if (!fullRow || !verifyPassword(currentPassword, String(fullRow.password_hash))) {
            res.status(403).json({ error: 'Password saat ini tidak cocok.' });
            return;
          }
        }

        const { data: updated, error } = await sb
          .from('lms_users')
          .update({
            password_hash: hashPassword(newPassword),
            must_change_password: false,
            updated_at: new Date().toISOString(),
          })
          .eq('uid', user.uid)
          .select('*')
          .single();

        if (error) throw error;
        res.json({ user: mapUserAccount(updated as DbUserRow) });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  // --- LMS Data Bootstrap (Strictly Role-Scoped!) ---
  app.get(
    '/api/lms/bootstrap',
    requireSupabase,
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const user = req.userAccount!;
      const previewRoleParam = req.query.previewRole as string | undefined;
      const previewCodeParam = req.query.previewCode as string | undefined;
      const classCodeParam = req.query.classCode as string | undefined;

      try {
        const [instRes, levelRows, subjectRows, classRows] = await Promise.all([
          sb.from('institution_settings').select('*').eq('id', 'institution').maybeSingle(),
          fetchAllRows(sb, 'levels', { order: { column: 'code', ascending: true } }),
          fetchAllRows(sb, 'subjects', { order: { column: 'code', ascending: true } }),
          fetchAllRows(sb, 'classes', { order: { column: 'code', ascending: true } }),
        ]);

        const institution = mapInstitution((instRes.data as Record<string, unknown>) ?? null);
        const levels = levelRows.map(mapLevel);
        const subjects = subjectRows.map(mapSubject);
        const classes = classRows.map(mapClassroom);

        const effectiveRole: UserRole =
          user.role === 'admin' && (previewRoleParam === 'guru' || previewRoleParam === 'siswa')
            ? previewRoleParam
            : user.role;

        if (user.role === 'admin' && effectiveRole === 'admin') {
          await reconcileTeacherNipsAndUsers(sb).catch((e) =>
            console.error('Auto reconcile teacher NIPs error:', e)
          );
          const [teacherRows, studentRows, userRows, contentRows, submissionRows, attendanceRows] =
            await Promise.all([
              fetchAllRows(sb, 'teachers', { order: { column: 'name', ascending: true } }),
              fetchAllRows(sb, 'students', { order: { column: 'name', ascending: true } }),
              fetchAllRows<DbUserRow>(sb, 'lms_users', {
                select:
                  'uid, username, email, display_name, role, linked_nip, linked_nis, selected_class_code, must_change_password, created_at, updated_at',
                order: { column: 'display_name', ascending: true },
              }),
              fetchAllRows(sb, 'contents', { order: { column: 'created_at', ascending: false } }),
              fetchAllRows(sb, 'submissions', { order: { column: 'submitted_at', ascending: false } }),
              fetchAllRows(sb, 'attendance', { order: { column: 'date', ascending: false } }),
            ]);

          const mappedContents = contentRows.map(mapContent);
          const mappedSubmissions = reconcileSubmissionScores(
            submissionRows.map(mapSubmission),
            mappedContents
          );

          res.json({
            institution,
            levels,
            subjects,
            classes,
            teachers: teacherRows.map(mapTeacher),
            students: studentRows.map(mapStudent),
            usersList: userRows.map(mapUserAccount),
            contents: mappedContents,
            submissions: mappedSubmissions,
            attendance: attendanceRows.map(mapAttendance),
          });
          return;
        }

        if (effectiveRole === 'guru') {
          const activeClasses = parseClassCodes(
            classCodeParam !== undefined ? classCodeParam : user.selectedClassCode
          );
          const [teacherRows, classCountRows, studentRows, contentRows, submissionRows, attendanceRows] =
            await Promise.all([
              fetchAllRows(sb, 'teachers', { order: { column: 'name', ascending: true } }),
              fetchAllRows<{ class_code: string }>(sb, 'students', { select: 'class_code' }),
              activeClasses.length > 0
                ? fetchAllRows(sb, 'students', {
                    in: [['class_code', activeClasses]],
                    order: { column: 'name', ascending: true },
                  })
                : Promise.resolve([]),
              activeClasses.length > 0
                ? fetchAllRows(sb, 'contents', {
                    in: [['class_code', activeClasses]],
                    order: { column: 'created_at', ascending: false },
                  })
                : Promise.resolve([]),
              activeClasses.length > 0
                ? fetchAllRows(sb, 'submissions', {
                    in: [['class_code', activeClasses]],
                    order: { column: 'submitted_at', ascending: false },
                  })
                : Promise.resolve([]),
              activeClasses.length > 0
                ? fetchAllRows(sb, 'attendance', {
                    in: [['class_code', activeClasses]],
                    order: { column: 'date', ascending: false },
                  })
                : Promise.resolve([]),
            ]);

          const classStudentCounts: Record<string, number> = {};
          for (const row of classCountRows) {
            const code = String(row.class_code || '');
            if (code) {
              classStudentCounts[code] = (classStudentCounts[code] ?? 0) + 1;
            }
          }

          const mappedContents = contentRows.map(mapContent);
          const mappedSubmissions = reconcileSubmissionScores(
            submissionRows.map(mapSubmission),
            mappedContents
          );

          res.json({
            institution,
            levels,
            subjects,
            classes,
            teachers: teacherRows.map(mapTeacher),
            students: studentRows.map(mapStudent),
            usersList: [],
            contents: mappedContents,
            submissions: mappedSubmissions,
            attendance: attendanceRows.map(mapAttendance),
            classStudentCounts,
          });
          return;
        }

        // Siswa scope (self record + own class only)
        const targetNis =
          user.role === 'admin' && previewCodeParam ? sanitizeId(previewCodeParam) : user.linkedNis || '';
        const { data: selfStudentRow } = targetNis
          ? await sb.from('students').select('*').eq('nis', targetNis).maybeSingle()
          : { data: null };
        const selfStudent = selfStudentRow ? mapStudent(selfStudentRow as Record<string, unknown>) : null;
        const studentClass = selfStudent?.classCode || '';

        const [contentRows, submissionRows, attendanceRows] = await Promise.all([
          studentClass
            ? fetchAllRows(sb, 'contents', {
                eq: [['class_code', studentClass]],
                order: { column: 'created_at', ascending: false },
              })
            : Promise.resolve([]),
          targetNis
            ? fetchAllRows(sb, 'submissions', {
                eq: [['student_nis', targetNis]],
                order: { column: 'submitted_at', ascending: false },
              })
            : Promise.resolve([]),
          targetNis
            ? fetchAllRows(sb, 'attendance', {
                eq: [['student_nis', targetNis]],
                order: { column: 'date', ascending: false },
              })
            : Promise.resolve([]),
        ]);

        const mappedContents = contentRows.map(mapContent);
        const mappedSubmissions = reconcileSubmissionScores(
          submissionRows.map(mapSubmission),
          mappedContents
        );

        res.json({
          institution,
          levels,
          subjects,
          classes,
          teachers: [],
          students: selfStudent ? [selfStudent] : [],
          usersList: [],
          contents: mappedContents,
          submissions: mappedSubmissions,
          attendance: attendanceRows.map(mapAttendance),
        });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  // --- Teacher Class Selection (supports multiple comma-separated class codes) ---
  app.post(
    '/api/guru/select-class',
    requireSupabase,
    requireAuth,
    requireRole('guru', 'admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const user = req.userAccount!;
      const parsedCodes = parseClassCodes(String(req.body?.classCode ?? ''));
      const classCode = clampText(serializeClassCodes(parsedCodes), 400);
      if (user.role === 'guru') {
        await sb
          .from('lms_users')
          .update({ selected_class_code: classCode, updated_at: new Date().toISOString() })
          .eq('uid', user.uid);
      }
      res.json({ ok: true, classCode });
    }
  );

  // --- Teacher & Admin Content / Attendance / Grading ---
  app.post(
    '/api/contents',
    requireSupabase,
    requireAuth,
    requireRole('admin', 'guru'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const user = req.userAccount!;
      const body = req.body ?? {};
      const id = sanitizeId(String(body.id || `cnt_${Date.now()}`));
      if (!id) {
        res.status(400).json({ error: 'ID materi tidak valid.' });
        return;
      }

      const rawMediaUrl = String(body.mediaUrl ?? '').trim().slice(0, 400000);
      const isSafeMediaUrl =
        !rawMediaUrl ||
        /^https?:\/\//i.test(rawMediaUrl) ||
        /^data:(application\/pdf|image\/[a-z0-9.+-]+);base64,/i.test(rawMediaUrl);
      if (!isSafeMediaUrl) {
        res.status(400).json({ error: 'URL lampiran atau tautan media tidak diizinkan.' });
        return;
      }

      const type = ['article', 'video', 'pdf', 'quiz'].includes(body.type) ? body.type : 'article';
      const now = new Date().toISOString();
      const rawAssignedDate = clampText(String(body.assignedDate ?? ''), 10);
      const createdAtValue = /^\d{4}-\d{2}-\d{2}$/.test(rawAssignedDate)
        ? `${rawAssignedDate}T08:00:00+07:00`
        : now;
      try {
        const { error } = await sb.from('contents').upsert({
          id,
          title: clampText(String(body.title ?? ''), 180),
          type,
          class_code: sanitizeId(String(body.classCode ?? 'UMUM')) || 'UMUM',
          subject_code: sanitizeId(String(body.subjectCode ?? 'UMUM')) || 'UMUM',
          subject_name: clampText(String(body.subjectName ?? 'Umum'), 120),
          teacher_nip: sanitizeId(String(body.teacherNip ?? user.linkedNip ?? 'ADMIN')),
          teacher_name: clampText(String(body.teacherName ?? user.displayName), 120),
          author_uid: user.uid,
          summary: clampText(String(body.summary ?? ''), 500),
          article_body: clampText(String(body.articleBody ?? ''), 20000),
          media_url: rawMediaUrl,
          file_name: clampText(String(body.fileName ?? ''), 160),
          is_assignment: Boolean(type === 'quiz' ? true : body.isAssignment),
          max_points: Math.max(0, Math.min(1000, Number(body.maxPoints) || 100)),
          quiz_questions:
            type === 'quiz'
              ? {
                  shuffleQuestions: Boolean(body.shuffleQuestions),
                  shuffleOptions: Boolean(body.shuffleOptions),
                  questions: sanitizeQuizQuestions(body.quizQuestions),
                }
              : [],
          due_date: clampText(String(body.dueDate ?? ''), 32),
          created_at: createdAtValue,
          updated_at: now,
        });
        if (error) throw error;
        res.json({ ok: true, id });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.delete(
    '/api/contents/:id',
    requireSupabase,
    requireAuth,
    requireRole('admin', 'guru'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const user = req.userAccount!;
      const id = sanitizeId(String(req.params.id ?? ''));
      if (!id) {
        res.status(400).json({ error: 'ID materi tidak valid.' });
        return;
      }
      try {
        if (user.role === 'guru') {
          const { data: existing } = await sb
            .from('contents')
            .select('author_uid, teacher_nip')
            .eq('id', id)
            .maybeSingle();
          if (
            existing &&
            existing.author_uid !== user.uid &&
            (!user.linkedNip || existing.teacher_nip !== user.linkedNip)
          ) {
            res.status(403).json({ error: 'Anda hanya dapat menghapus materi milik Anda sendiri.' });
            return;
          }
        }
        const { error } = await sb.from('contents').delete().eq('id', id);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/attendance',
    requireSupabase,
    requireAuth,
    requireRole('admin', 'guru'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const user = req.userAccount!;
      const body = req.body ?? {};
      const id = sanitizeId(String(body.id ?? ''));
      if (!id) {
        res.status(400).json({ error: 'ID presensi tidak valid.' });
        return;
      }
      const status = ['Hadir', 'Izin', 'Sakit', 'Alpha'].includes(body.status)
        ? body.status
        : 'Hadir';
      try {
        const { error } = await sb.from('attendance').upsert({
          id,
          date: clampText(String(body.date ?? ''), 10),
          class_code: sanitizeId(String(body.classCode ?? '')),
          subject_code: sanitizeId(String(body.subjectCode ?? 'UMUM')) || 'UMUM',
          student_nis: sanitizeId(String(body.studentNis ?? '')),
          student_name: clampText(String(body.studentName ?? ''), 120),
          status,
          note: clampText(String(body.note ?? ''), 200),
          recorded_by_uid: user.uid,
          teacher_nip: sanitizeId(String(body.teacherNip ?? user.linkedNip ?? 'ADMIN')),
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/submissions/reward',
    requireSupabase,
    requireAuth,
    requireRole('admin', 'guru'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const body = req.body ?? {};
      const id = sanitizeId(String(body.id ?? ''));
      if (!id) {
        res.status(400).json({ error: 'ID tugas tidak valid.' });
        return;
      }
      try {
        const { error } = await sb
          .from('submissions')
          .update({
            reward_points: Math.max(0, Math.min(1000, Number(body.rewardPoints) || 0)),
            teacher_feedback: clampText(String(body.teacherFeedback ?? ''), 500),
            status: 'graded',
            graded_at: new Date().toISOString(),
          })
          .eq('id', id);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  // --- Student Task Submission ---
  app.post('/api/submissions', requireSupabase, requireAuth, async (req: AuthedRequest, res: Response) => {
    const sb = req.supabase!;
    const user = req.userAccount!;
    const body = req.body ?? {};
    const contentId = sanitizeId(String(body.contentId ?? ''));
    const studentNis =
      user.role === 'siswa' ? user.linkedNis || '' : sanitizeId(String(body.studentNis ?? ''));
    const id = sanitizeId(`${contentId}__${studentNis}`);

    if (!contentId || !studentNis || !id) {
      res.status(400).json({ error: 'Data pengumpulan tugas tidak lengkap.' });
      return;
    }

    try {
      const [{ data: contentRow }, { data: studentRow }, { data: existingSub }] = await Promise.all([
        sb.from('contents').select('*').eq('id', contentId).maybeSingle(),
        sb.from('students').select('*').eq('nis', studentNis).maybeSingle(),
        sb.from('submissions').select('reward_points, status').eq('id', id).maybeSingle(),
      ]);

      if (!contentRow || !studentRow) {
        res.status(404).json({ error: 'Materi atau data siswa tidak ditemukan.' });
        return;
      }

      if (user.role === 'siswa' && isContentExpired(String(contentRow.due_date ?? ''))) {
        res.status(403).json({
          error: 'Batas waktu materi/tugas ini telah berakhir. Respon tidak dapat dikirim lagi.',
        });
        return;
      }

      if (existingSub && existingSub.status === 'graded' && user.role === 'siswa') {
        res.status(403).json({ error: 'Tugas sudah dinilai guru dan tidak dapat diubah lagi.' });
        return;
      }

      const validAnsTypes = new Set<QuizQuestionType>(['pg', 'mcma', 'uraian', 'menjodohkan']);
      const answers: Array<number | CbtAnswerEntry> = Array.isArray(body.answers)
        ? body.answers.slice(0, 100).map((item: unknown) => {
            if (typeof item === 'number') return item;
            if (item && typeof item === 'object') {
              const e = item as Record<string, unknown>;
              const entryType: QuizQuestionType = validAnsTypes.has(e.type as QuizQuestionType)
                ? (e.type as QuizQuestionType)
                : 'pg';
              const cleanMatches: Record<number, string> = {};
              if (e.matches && typeof e.matches === 'object') {
                for (const [k, v] of Object.entries(e.matches as Record<string, unknown>)) {
                  const ki = Number(k);
                  if (Number.isInteger(ki) && ki >= 0 && ki < 20) {
                    cleanMatches[ki] = clampText(String(v ?? ''), 400);
                  }
                }
              }
              return {
                questionId: sanitizeId(String(e.questionId ?? '')),
                type: entryType,
                selectedIndex:
                  typeof e.selectedIndex === 'number' && Number.isInteger(e.selectedIndex)
                    ? e.selectedIndex
                    : undefined,
                selectedIndices: Array.isArray(e.selectedIndices)
                  ? e.selectedIndices
                      .map((v) => Number(v))
                      .filter((n) => Number.isInteger(n) && n >= 0 && n < 10)
                  : undefined,
                textAnswer:
                  typeof e.textAnswer === 'string' ? clampText(e.textAnswer, 2000) : undefined,
                matches: Object.keys(cleanMatches).length > 0 ? cleanMatches : undefined,
              };
            }
            return -1;
          })
        : [];
      let autoScore = 0;
      let totalAutoGradable = 0;
      let earnedRatio = 0;
      if (String(contentRow.type) === 'quiz') {
        const quizPayload = normalizeQuizPayload(contentRow.quiz_questions);
        const graded = calculateCbtAutoScore(quizPayload.quizQuestions, answers);
        autoScore = graded.autoScore;
        earnedRatio = graded.earnedRatio;
        totalAutoGradable = graded.totalAutoGradable;
      }

      const nowIso = new Date().toISOString();
      const studentClass = String(studentRow.class_code);
      const { error } = await sb.from('submissions').upsert({
        id,
        content_id: contentId,
        content_title: String(contentRow.title),
        content_type: String(contentRow.type),
        class_code: studentClass,
        subject_name: String(contentRow.subject_name),
        student_nis: studentNis,
        student_name: String(studentRow.name),
        student_uid: user.uid,
        answers,
        answer_note: clampText(String(body.answerNote ?? ''), 3000),
        auto_score: autoScore,
        reward_points: existingSub ? Number(existingSub.reward_points ?? 0) : 0,
        teacher_feedback: '',
        status: 'submitted',
        submitted_at: nowIso,
      });
      if (error) throw error;

      // Auto-record LMS Participation (+20 poin reward) when student responds or submits
      const todayWib = extractDateWib(nowIso);
      const attId = sanitizeId(`${todayWib}__${studentClass}__${studentNis}`);
      if (attId) {
        const { data: existingAtt } = await sb
          .from('attendance')
          .select('status')
          .eq('id', attId)
          .maybeSingle();
        if (!existingAtt || existingAtt.status !== 'Hadir') {
          await sb.from('attendance').upsert({
            id: attId,
            date: todayWib,
            class_code: studentClass,
            subject_code: sanitizeId(String(contentRow.subject_code ?? 'UMUM')) || 'UMUM',
            student_nis: studentNis,
            student_name: String(studentRow.name),
            status: 'Hadir',
            note: 'Aktif merespon materi/tugas LMS',
            recorded_by_uid: user.uid,
            teacher_nip: sanitizeId(String(contentRow.teacher_nip ?? 'ADMIN')) || 'ADMIN',
            updated_at: nowIso,
          });
        }
      }

      res.json({
        ok: true,
        autoScore,
        totalAutoGradable,
        earnedCount: earnedRatio,
      });
    } catch (err) {
      res.status(500).json({ error: formatSupabaseError(err) });
    }
  });

  // --- Admin Endpoints ---
  app.post(
    '/api/admin/institution',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const user = req.userAccount!;
      const body = req.body ?? {};
      try {
        const { error } = await sb.from('institution_settings').upsert({
          id: 'institution',
          title1: clampText(String(body.title1 ?? ''), 160),
          title2: clampText(String(body.title2 ?? ''), 160),
          title3: clampText(String(body.title3 ?? ''), 240),
          title4: clampText(String(body.title4 ?? ''), 240),
          school_logo_data: String(body.schoolLogoData ?? '').slice(0, 350000),
          dinas_logo_data: String(body.dinasLogoData ?? '').slice(0, 350000),
          updated_by: user.uid,
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/seed',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const now = new Date().toISOString();
      try {
        await sb.from('levels').upsert([
          { code: 'SMA-X', name: 'Kelas X (Fase E)', updated_at: now },
          { code: 'SMA-XI', name: 'Kelas XI (Fase F)', updated_at: now },
          { code: 'SMA-XII', name: 'Kelas XII (Fase F Lanjutan)', updated_at: now },
        ]);
        await sb.from('subjects').upsert([
          { code: 'MAT-01', name: 'Matematika Lanjut', updated_at: now },
          { code: 'FIS-01', name: 'Fisika Terapan', updated_at: now },
          { code: 'INF-01', name: 'Informatika & Pemrograman', updated_at: now },
          { code: 'IND-01', name: 'Bahasa Indonesia', updated_at: now },
        ]);
        await sb.from('classes').upsert([
          { code: 'X-IPA-1', name: 'X Merdeka 1', level_code: 'SMA-X', level_name: 'Kelas X (Fase E)', updated_at: now },
          { code: 'XI-IPA-1', name: 'XI Saintek 1', level_code: 'SMA-XI', level_name: 'Kelas XI (Fase F)', updated_at: now },
          { code: 'XII-IPA-1', name: 'XII Saintek 1', level_code: 'SMA-XII', level_name: 'Kelas XII (Fase F Lanjutan)', updated_at: now },
        ]);
        await sb.from('teachers').upsert([
          { nip: '19850412201001', name: 'Budi Santoso', title: 'M.Pd.', access_pin: '1234', updated_at: now },
          { nip: '19890721201502', name: 'Siti Aminah', title: 'S.Si., M.Sc.', access_pin: '1234', updated_at: now },
        ]);
        await sb.from('students').upsert([
          { nis: '2026001', name: 'Aditya Pratama', gender: 'L', class_code: 'X-IPA-1', class_name: 'X Merdeka 1', updated_at: now },
          { nis: '2026002', name: 'Nadia Kusuma', gender: 'P', class_code: 'X-IPA-1', class_name: 'X Merdeka 1', updated_at: now },
          { nis: '2026003', name: 'Raka Mahendra', gender: 'L', class_code: 'XI-IPA-1', class_name: 'XI Saintek 1', updated_at: now },
          { nis: '2026004', name: 'Zahra Putri', gender: 'P', class_code: 'XII-IPA-1', class_name: 'XII Saintek 1', updated_at: now },
        ]);
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/students',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const body = req.body ?? {};
      const nis = sanitizeId(String(body.nis ?? ''));
      if (!nis) {
        res.status(400).json({ error: 'NIS tidak valid.' });
        return;
      }
      try {
        const { error } = await sb.from('students').upsert({
          nis,
          name: clampText(String(body.name ?? ''), 120),
          gender: body.gender === 'P' ? 'P' : 'L',
          class_code: sanitizeId(String(body.classCode ?? 'UMUM')) || 'UMUM',
          class_name: clampText(String(body.className ?? 'Belum Ditentukan / Keluar'), 100),
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/students/bulk-class',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const nisList: string[] = Array.isArray(req.body?.nisList)
        ? req.body.nisList.map((v: unknown) => sanitizeId(String(v))).filter(Boolean)
        : [];
      const classCode = sanitizeId(String(req.body?.classCode ?? 'UMUM')) || 'UMUM';
      const className = clampText(String(req.body?.className ?? 'Belum Ditentukan / Keluar'), 100);
      if (nisList.length === 0) {
        res.status(400).json({ error: 'Tidak ada siswa yang dipilih.' });
        return;
      }
      try {
        for (let i = 0; i < nisList.length; i += 400) {
          const chunk = nisList.slice(i, i + 400);
          const { error } = await sb
            .from('students')
            .update({ class_code: classCode, class_name: className, updated_at: new Date().toISOString() })
            .in('nis', chunk);
          if (error) throw error;
        }
        res.json({ ok: true, count: nisList.length });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/students/bulk-delete',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const nisList: string[] = Array.isArray(req.body?.nisList)
        ? req.body.nisList.map((v: unknown) => sanitizeId(String(v))).filter(Boolean)
        : [];
      if (nisList.length === 0) {
        res.status(400).json({ error: 'Tidak ada siswa yang dipilih.' });
        return;
      }
      try {
        for (let i = 0; i < nisList.length; i += 400) {
          const chunk = nisList.slice(i, i + 400);
          const { error } = await sb.from('students').delete().in('nis', chunk);
          if (error) throw error;
        }
        res.json({ ok: true, count: nisList.length });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.delete(
    '/api/admin/students/:nis',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const nis = sanitizeId(String(req.params.nis ?? ''));
      if (!nis) {
        res.status(400).json({ error: 'NIS tidak valid.' });
        return;
      }
      try {
        const { error } = await sb.from('students').delete().eq('nis', nis);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/teachers',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const body = req.body ?? {};
      const nip = cleanNip(String(body.nip ?? ''));
      if (!nip) {
        res.status(400).json({ error: 'NIP tidak valid.' });
        return;
      }
      const cleanName = clampText(String(body.name ?? ''), 120);
      const loginPassword = String(body.loginPassword ?? '').trim();
      if (loginPassword && loginPassword.length < 6) {
        res.status(400).json({ error: 'Password login guru minimal 6 karakter.' });
        return;
      }
      try {
        const { error } = await sb.from('teachers').upsert({
          nip,
          name: cleanName,
          title: clampText(String(body.title ?? ''), 64),
          access_pin: clampText(String(body.accessPin ?? ''), 32),
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;

        if (loginPassword) {
          const username = `guru_${nip.toLowerCase()}`;
          await sb.from('lms_users').upsert(
            {
              uid: username,
              username,
              email: `${username}@nusantaralms.local`,
              display_name: cleanName || nip,
              role: 'guru',
              linked_nip: nip,
              linked_nis: '',
              selected_class_code: '',
              password_hash: hashPassword(loginPassword),
              must_change_password: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'username' }
          );
        }
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.delete(
    '/api/admin/teachers/:nip',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const nip = cleanNip(String(req.params.nip ?? ''));
      try {
        const { error } = await sb.from('teachers').delete().eq('nip', nip);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/levels',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const code = sanitizeId(String(req.body?.code ?? ''));
      if (!code) {
        res.status(400).json({ error: 'Kode Jenjang tidak valid.' });
        return;
      }
      try {
        const { error } = await sb.from('levels').upsert({
          code,
          name: clampText(String(req.body?.name ?? ''), 100),
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.delete(
    '/api/admin/levels/:code',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const code = sanitizeId(String(req.params.code ?? ''));
      try {
        const { error } = await sb.from('levels').delete().eq('code', code);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/subjects',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const code = sanitizeId(String(req.body?.code ?? ''));
      if (!code) {
        res.status(400).json({ error: 'Kode Mapel tidak valid.' });
        return;
      }
      try {
        const { error } = await sb.from('subjects').upsert({
          code,
          name: clampText(String(req.body?.name ?? ''), 120),
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.delete(
    '/api/admin/subjects/:code',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const code = sanitizeId(String(req.params.code ?? ''));
      try {
        const { error } = await sb.from('subjects').delete().eq('code', code);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/classes',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const body = req.body ?? {};
      const code = sanitizeId(String(body.code ?? ''));
      if (!code) {
        res.status(400).json({ error: 'Kode Kelas tidak valid.' });
        return;
      }
      try {
        const { error } = await sb.from('classes').upsert({
          code,
          name: clampText(String(body.name ?? ''), 100),
          level_code: sanitizeId(String(body.levelCode ?? 'UMUM')) || 'UMUM',
          level_name: clampText(String(body.levelName ?? 'Umum'), 100),
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.delete(
    '/api/admin/classes/:code',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const code = sanitizeId(String(req.params.code ?? ''));
      try {
        const { error } = await sb.from('classes').delete().eq('code', code);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  // --- Bulk Master Import (append_skip / overwrite_matching / replace_all) ---
  app.post(
    '/api/admin/master/import',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const collectionName = String(req.body?.collection ?? '');
      const mode = String(req.body?.mode ?? 'overwrite_matching');
      const items = Array.isArray(req.body?.items) ? (req.body.items as Array<Record<string, unknown>>) : [];

      if (!['levels', 'subjects', 'classes', 'teachers', 'students'].includes(collectionName)) {
        res.status(400).json({ error: 'Koleksi target tidak valid.' });
        return;
      }

      const pkMap: Record<string, string> = {
        levels: 'code',
        subjects: 'code',
        classes: 'code',
        teachers: 'nip',
        students: 'nis',
      };
      const pk = pkMap[collectionName];

      try {
        const existingRows = await fetchAllRows<Record<string, unknown>>(sb, collectionName, {
          select: pk,
        });
        const existingIds = new Set(existingRows.map((r) => String(r[pk])));

        if (mode === 'replace_all' && existingRows.length > 0) {
          const toDelete = existingRows.map((r) => String(r[pk]));
          for (let i = 0; i < toDelete.length; i += 400) {
            const { error } = await sb
              .from(collectionName)
              .delete()
              .in(pk, toDelete.slice(i, i + 400));
            if (error) throw error;
          }
          existingIds.clear();
        }

        const now = new Date().toISOString();
        const deduped = new Map<string, Record<string, unknown>>();
        let skipped = 0;
        const isAppendOnly = mode === 'append' || mode === 'append_skip';

        for (const item of items) {
          const rawId =
            collectionName === 'teachers'
              ? cleanNip(String(item.id ?? item[pk] ?? ''))
              : collectionName === 'students'
                ? cleanNis(String(item.id ?? item[pk] ?? ''))
                : sanitizeId(String(item.id ?? item[pk] ?? ''));
          if (!rawId) continue;
          if (isAppendOnly && existingIds.has(rawId)) {
            skipped += 1;
            continue;
          }

          if (collectionName === 'students') {
            deduped.set(rawId, {
              nis: rawId,
              name: clampText(String(item.name ?? ''), 120) || rawId,
              gender: item.gender === 'P' ? 'P' : 'L',
              class_code: sanitizeId(String(item.classCode ?? 'UMUM')) || 'UMUM',
              class_name: clampText(String(item.className ?? 'Belum Ditentukan / Keluar'), 100),
              updated_at: now,
            });
          } else if (collectionName === 'teachers') {
            deduped.set(rawId, {
              nip: rawId,
              name: clampText(String(item.name ?? ''), 120) || rawId,
              title: clampText(String(item.title ?? ''), 64),
              access_pin: clampText(String(item.accessPin ?? ''), 32),
              updated_at: now,
            });
          } else if (collectionName === 'classes') {
            deduped.set(rawId, {
              code: rawId,
              name: clampText(String(item.name ?? ''), 100) || rawId,
              level_code: sanitizeId(String(item.levelCode ?? 'UMUM')) || 'UMUM',
              level_name: clampText(String(item.levelName ?? 'Umum'), 100),
              updated_at: now,
            });
          } else {
            deduped.set(rawId, {
              code: rawId,
              name: clampText(String(item.name ?? ''), 120) || rawId,
              updated_at: now,
            });
          }
        }

        const payload = Array.from(deduped.values());
        let inserted = 0;
        let updated = 0;
        for (const row of payload) {
          const rowId = String(row[pk]);
          if (existingIds.has(rowId)) {
            updated += 1;
          } else {
            inserted += 1;
          }
        }

        for (let i = 0; i < payload.length; i += 400) {
          const chunk = payload.slice(i, i + 400);
          const { error } = await sb.from(collectionName).upsert(chunk, { onConflict: pk });
          if (error) throw error;
        }

        if (collectionName === 'teachers') {
          await reconcileTeacherNipsAndUsers(sb).catch(() => {});
        }

        res.json({ ok: true, inserted, updated, skipped });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  // --- Admin Password Update & User Provisioning ---
  app.post(
    '/api/admin/users/admin-password',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const user = req.userAccount!;
      const newPassword = String(req.body?.newPassword ?? '');
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Password Admin minimal 6 karakter.' });
        return;
      }
      try {
        const { error } = await sb
          .from('lms_users')
          .update({
            password_hash: hashPassword(newPassword),
            must_change_password: false,
            updated_at: new Date().toISOString(),
          })
          .eq('uid', user.uid);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/users/provision',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const role = req.body?.role;
      const cleanCode = role === 'guru' ? cleanNip(String(req.body?.code ?? '')) : cleanNis(String(req.body?.code ?? ''));
      let displayName = clampText(String(req.body?.displayName ?? ''), 120) || cleanCode;
      const password = String(req.body?.password ?? '');
      const mustChangePassword = req.body?.mustChangePassword !== false;

      if ((role !== 'guru' && role !== 'siswa') || !cleanCode || password.length < 6) {
        res.status(400).json({ error: 'Data akun tidak valid (minimal 6 karakter password).' });
        return;
      }

      if (role === 'guru') {
        const { data: tRow } = await sb.from('teachers').select('name').eq('nip', cleanCode).maybeSingle();
        if (tRow?.name) displayName = String(tRow.name);
      }

      const username = `${role}_${cleanCode.toLowerCase()}`;
      try {
        const { data: existing } = await sb
          .from('lms_users')
          .select('uid')
          .eq('username', username)
          .maybeSingle();

        if (existing) {
          res.status(409).json({
            error: `Akun login untuk ${role === 'guru' ? 'NIP' : 'NIS'} "${cleanCode}" sudah terdaftar.`,
          });
          return;
        }

        const { error } = await sb.from('lms_users').insert({
          uid: username,
          username,
          email: `${username}@nusantaralms.local`,
          display_name: displayName,
          role,
          linked_nip: role === 'guru' ? cleanCode : '',
          linked_nis: role === 'siswa' ? cleanCode : '',
          selected_class_code: '',
          password_hash: hashPassword(password),
          must_change_password: mustChangePassword,
        });
        if (error) throw error;
        res.json({ ok: true, uid: username });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  // Batch provision all 845+ Guru & Siswa in Supabase in < 1 second (zero rate limit!)
  app.post(
    '/api/admin/users/bulk-provision',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const items = Array.isArray(req.body?.items)
        ? (req.body.items as Array<{
            role: 'guru' | 'siswa';
            code: string;
            displayName: string;
            password: string;
          }>)
        : [];

      if (items.length === 0) {
        res.status(400).json({ error: 'Daftar target akun kosong.' });
        return;
      }

      try {
        const existingRows = await fetchAllRows<{ username: string }>(sb, 'lms_users', {
          select: 'username',
        });
        const existingSet = new Set(existingRows.map((r) => r.username));

        const teacherMap = new Map<string, string>();
        if (items.some((it) => it.role === 'guru')) {
          const tRows = await fetchAllRows<{ nip: string; name: string }>(sb, 'teachers', {
            select: 'nip, name',
          });
          tRows.forEach((t) => teacherMap.set(cleanNip(t.nip), t.name));
        }

        const now = new Date().toISOString();
        const toInsert: Array<Record<string, unknown>> = [];
        const results: Array<{
          role: 'Guru' | 'Siswa';
          username: string;
          name: string;
          password: string;
          status: string;
        }> = [];

        // Cache scrypt hash per unique password (makes 845+ standardized passwords instantaneous!)
        const hashCache = new Map<string, string>();
        const getHash = (pw: string) => {
          const hit = hashCache.get(pw);
          if (hit) return hit;
          const h = hashPassword(pw);
          hashCache.set(pw, h);
          return h;
        };

        for (const item of items) {
          if (item.role !== 'guru' && item.role !== 'siswa') continue;
          const cleanCode = item.role === 'guru' ? cleanNip(String(item.code ?? '')) : cleanNis(String(item.code ?? ''));
          const pw = String(item.password ?? '');
          if (!cleanCode || pw.length < 6) continue;
          const accountUsername = `${item.role}_${cleanCode.toLowerCase()}`;
          const name =
            item.role === 'guru' && teacherMap.get(cleanCode)
              ? teacherMap.get(cleanCode)!
              : clampText(String(item.displayName ?? cleanCode), 120) || cleanCode;

          if (existingSet.has(accountUsername)) {
            results.push({
              role: item.role === 'guru' ? 'Guru' : 'Siswa',
              username: cleanCode,
              name,
              password: '(Sudah Punya Password)',
              status: 'Sudah Terdaftar',
            });
            continue;
          }

          existingSet.add(accountUsername);
          toInsert.push({
            uid: accountUsername,
            username: accountUsername,
            email: `${accountUsername}@nusantaralms.local`,
            display_name: name,
            role: item.role,
            linked_nip: item.role === 'guru' ? cleanCode : '',
            linked_nis: item.role === 'siswa' ? cleanCode : '',
            selected_class_code: '',
            password_hash: getHash(pw),
            must_change_password: true,
            created_at: now,
            updated_at: now,
          });
          results.push({
            role: item.role === 'guru' ? 'Guru' : 'Siswa',
            username: cleanCode,
            name,
            password: pw,
            status: 'Aktif · Wajib Ganti Password',
          });
        }

        for (let i = 0; i < toInsert.length; i += 400) {
          const chunk = toInsert.slice(i, i + 400);
          const { error } = await sb.from('lms_users').insert(chunk);
          if (error) throw error;
        }

        res.json({ ok: true, results, insertedCount: toInsert.length });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.delete(
    '/api/admin/users/:uid',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      const uid = sanitizeId(String(req.params.uid ?? ''));
      if (!uid || uid === req.userAccount?.uid) {
        res.status(400).json({ error: 'Akun aktif tidak dapat dihapus.' });
        return;
      }
      try {
        const { error } = await sb.from('lms_users').delete().eq('uid', uid);
        if (error) throw error;
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  app.post(
    '/api/admin/users/sync-from-teachers',
    requireSupabase,
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res: Response) => {
      const sb = req.supabase!;
      try {
        const stats = await reconcileTeacherNipsAndUsers(sb);
        res.json({ ok: true, ...stats });
      } catch (err) {
        res.status(500).json({ error: formatSupabaseError(err) });
      }
    }
  );

  return app;
}

async function startServer() {
  const app = createApiApp();

  // --- Vite Dev Middleware / Production Static Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LMS SMANSAR (Supabase) berjalan pada port ${PORT}`);
  });
}

if (!process.env.VERCEL) {
  void startServer();
}
