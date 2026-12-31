import type {
  AttendanceRecord,
  Classroom,
  EducationLevel,
  InstitutionSetting,
  LearningContent,
  Student,
  Subject,
  Submission,
  Teacher,
  UserAccount,
  UserRole,
} from '../types/lms';

export const DEFAULT_GURU_PASSWORD = 'guru123456*';
export const DEFAULT_SISWA_PASSWORD = 'siswa123456*';

// Kept purely in JS memory (never localStorage/sessionStorage) alongside HttpOnly cookie fallback
let memorySessionToken = '';

export function setSessionToken(token: string): void {
  memorySessionToken = token;
}

export function clearSessionToken(): void {
  memorySessionToken = '';
}

export interface AuthStatusResponse {
  configured: boolean;
  schemaReady: boolean;
  adminClaimed: boolean;
  adminEnvConfigured: boolean;
  institution: InstitutionSetting;
  schemaSql?: string;
  error?: string;
}

export interface BootstrapPayload {
  institution: InstitutionSetting;
  levels: EducationLevel[];
  subjects: Subject[];
  classes: Classroom[];
  teachers: Teacher[];
  students: Student[];
  usersList: UserAccount[];
  contents: LearningContent[];
  submissions: Submission[];
  attendance: AttendanceRecord[];
  classStudentCounts?: Record<string, number>;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiRequest<T>(
  url: string,
  options?: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: unknown;
  }
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (memorySessionToken) {
    headers['Authorization'] = `Bearer ${memorySessionToken}`;
  }

  const res = await fetch(url, {
    method: options?.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' && data.error
        ? data.error
        : `Permintaan gagal (${res.status})`,
      res.status
    );
  }
  return data as T;
}

export function generateReadablePassword(length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i += 1) {
      arr[i] = Math.floor(Math.random() * alphabet.length);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[arr[i] % alphabet.length];
  }
  return out;
}

export const supabaseApi = {
  getStatus: () => apiRequest<AuthStatusResponse>('/api/auth/status'),
  setupAdmin: async (password: string) => {
    const res = await apiRequest<{ token: string; user: UserAccount }>(
      '/api/auth/setup-admin',
      { method: 'POST', body: { password } }
    );
    setSessionToken(res.token);
    return res.user;
  },
  login: async (role: UserRole, username: string, password: string) => {
    const res = await apiRequest<{ token: string; user: UserAccount }>(
      '/api/auth/login',
      { method: 'POST', body: { role, username, password } }
    );
    setSessionToken(res.token);
    return res.user;
  },
  activate: async (
    role: 'guru' | 'siswa',
    code: string,
    password: string,
    accessPin?: string
  ) => {
    const res = await apiRequest<{ token: string; user: UserAccount }>(
      '/api/auth/activate',
      { method: 'POST', body: { role, code, password, accessPin } }
    );
    setSessionToken(res.token);
    return res.user;
  },
  getMe: () => apiRequest<{ user: UserAccount }>('/api/auth/me'),
  logout: async () => {
    clearSessionToken();
    await apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }).catch(
      () => {}
    );
  },
  changePassword: (newPassword: string, currentPassword?: string) =>
    apiRequest<{ user: UserAccount }>('/api/auth/change-password', {
      method: 'POST',
      body: { newPassword, currentPassword },
    }),
  getBootstrap: (params?: {
    previewRole?: UserRole;
    previewCode?: string;
    classCode?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.previewRole) q.set('previewRole', params.previewRole);
    if (params?.previewCode) q.set('previewCode', params.previewCode);
    if (params?.classCode) q.set('classCode', params.classCode);
    const qs = q.toString();
    return apiRequest<BootstrapPayload>(
      `/api/lms/bootstrap${qs ? `?${qs}` : ''}`
    );
  },
  selectTeacherClass: (classCode: string | null) =>
    apiRequest<{ ok: boolean }>('/api/guru/select-class', {
      method: 'POST',
      body: { classCode: classCode ?? '' },
    }),
  saveContent: (payload: Partial<LearningContent>) =>
    apiRequest<{ ok: boolean; id: string }>('/api/contents', {
      method: 'POST',
      body: payload,
    }),
  deleteContent: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/contents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  markAttendance: (payload: Partial<AttendanceRecord>) =>
    apiRequest<{ ok: boolean }>('/api/attendance', {
      method: 'POST',
      body: payload,
    }),
  giveReward: (payload: { id: string; rewardPoints: number; teacherFeedback: string }) =>
    apiRequest<{ ok: boolean }>('/api/submissions/reward', {
      method: 'POST',
      body: payload,
    }),
  submitTask: (payload: {
    contentId: string;
    studentNis?: string;
    answers: Array<number | import('../types/lms').CbtAnswerEntry>;
    answerNote: string;
  }) =>
    apiRequest<{
      ok: boolean;
      autoScore: number;
      maxPoints?: number;
      totalAutoGradable?: number;
      earnedCount?: number;
    }>('/api/submissions', {
      method: 'POST',
      body: payload,
    }),
  saveInstitution: (payload: InstitutionSetting) =>
    apiRequest<{ ok: boolean }>('/api/admin/institution', {
      method: 'POST',
      body: payload,
    }),
  seedStarterData: () =>
    apiRequest<{ ok: boolean }>('/api/admin/seed', { method: 'POST' }),
  saveStudent: (payload: Student) =>
    apiRequest<{ ok: boolean }>('/api/admin/students', {
      method: 'POST',
      body: payload,
    }),
  bulkAssignStudentClass: (payload: {
    nisList: string[];
    classCode: string;
    className: string;
  }) =>
    apiRequest<{ ok: boolean; count: number }>('/api/admin/students/bulk-class', {
      method: 'POST',
      body: payload,
    }),
  bulkDeleteStudents: (nisList: string[]) =>
    apiRequest<{ ok: boolean; count: number }>('/api/admin/students/bulk-delete', {
      method: 'POST',
      body: { nisList },
    }),
  deleteStudent: (nis: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/students/${encodeURIComponent(nis)}`, {
      method: 'DELETE',
    }),
  saveTeacher: (payload: Teacher & { loginPassword?: string }) =>
    apiRequest<{ ok: boolean }>('/api/admin/teachers', {
      method: 'POST',
      body: payload,
    }),
  deleteTeacher: (nip: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/teachers/${encodeURIComponent(nip)}`, {
      method: 'DELETE',
    }),
  saveLevel: (payload: EducationLevel) =>
    apiRequest<{ ok: boolean }>('/api/admin/levels', {
      method: 'POST',
      body: payload,
    }),
  deleteLevel: (code: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/levels/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    }),
  saveSubject: (payload: Subject) =>
    apiRequest<{ ok: boolean }>('/api/admin/subjects', {
      method: 'POST',
      body: payload,
    }),
  deleteSubject: (code: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/subjects/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    }),
  saveClass: (payload: Classroom) =>
    apiRequest<{ ok: boolean }>('/api/admin/classes', {
      method: 'POST',
      body: payload,
    }),
  deleteClass: (code: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/classes/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    }),
  importMaster: (payload: {
    collection: 'levels' | 'subjects' | 'classes' | 'teachers' | 'students';
    mode: 'append' | 'append_skip' | 'overwrite' | 'overwrite_matching' | 'replace_all';
    items: Array<Record<string, unknown>>;
  }) =>
    apiRequest<{ ok: boolean; inserted: number; updated: number; skipped: number }>(
      '/api/admin/master/import',
      { method: 'POST', body: payload }
    ),
  setAdminPassword: (newPassword: string) =>
    apiRequest<{ ok: boolean }>('/api/admin/users/admin-password', {
      method: 'POST',
      body: { newPassword },
    }),
  provisionUser: (payload: {
    role: 'guru' | 'siswa';
    code: string;
    displayName: string;
    password: string;
    mustChangePassword?: boolean;
  }) =>
    apiRequest<{ ok: boolean; uid: string }>('/api/admin/users/provision', {
      method: 'POST',
      body: payload,
    }),
  bulkProvisionUsers: (
    items: Array<{
      role: 'guru' | 'siswa';
      code: string;
      displayName: string;
      password: string;
    }>
  ) =>
    apiRequest<{
      ok: boolean;
      insertedCount: number;
      results: Array<{
        role: 'Guru' | 'Siswa';
        username: string;
        name: string;
        password: string;
        status: string;
      }>;
    }>('/api/admin/users/bulk-provision', {
      method: 'POST',
      body: { items },
    }),
  deleteUser: (uid: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(uid)}`, {
      method: 'DELETE',
    }),
  syncTeachers: () =>
    apiRequest<{
      ok: boolean;
      cleanedTeachers: number;
      deduplicatedUsers: number;
      updatedUsers: number;
      totalTeachers: number;
    }>('/api/admin/users/sync-from-teachers', {
      method: 'POST',
    }),
};
