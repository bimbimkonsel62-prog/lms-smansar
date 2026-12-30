-- Nusantara LMS 3D — Skrip SQL Lengkap untuk Supabase (PostgreSQL)
-- Jalankan seluruh skrip ini di SQL Editor pada Dashboard Supabase Anda.

CREATE TABLE IF NOT EXISTS public.institution_settings (
  id TEXT PRIMARY KEY DEFAULT 'institution',
  title1 TEXT NOT NULL DEFAULT 'PEMERINTAH PROVINSI JAWA TENGAH',
  title2 TEXT NOT NULL DEFAULT 'DINAS PENDIDIKAN DAN KEBUDAYAAN',
  title3 TEXT NOT NULL DEFAULT 'SMA NEGERI NUSANTARA UNGGUL',
  title4 TEXT NOT NULL DEFAULT 'Jl. Pendidikan Raya No. 1 · Akreditasi A · Tahun Ajaran 2026/2027',
  school_logo_data TEXT NOT NULL DEFAULT '/src/assets/images/logo_sekolah_default_1798621211536.jpg',
  dinas_logo_data TEXT NOT NULL DEFAULT '/src/assets/images/logo_dinas_default_1798621210863.jpg',
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.levels (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subjects (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.classes (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  level_code TEXT NOT NULL DEFAULT 'UMUM',
  level_name TEXT NOT NULL DEFAULT 'Umum',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.teachers (
  nip TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  access_pin TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.students (
  nis TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('L', 'P')),
  class_code TEXT NOT NULL DEFAULT 'UMUM',
  class_name TEXT NOT NULL DEFAULT 'Belum Ditentukan / Keluar',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_class_code ON public.students (class_code);

CREATE TABLE IF NOT EXISTS public.lms_users (
  uid TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'guru', 'siswa')),
  linked_nip TEXT NOT NULL DEFAULT '',
  linked_nis TEXT NOT NULL DEFAULT '',
  selected_class_code TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lms_users_role ON public.lms_users (role);
CREATE INDEX IF NOT EXISTS idx_lms_users_nip ON public.lms_users (linked_nip);
CREATE INDEX IF NOT EXISTS idx_lms_users_nis ON public.lms_users (linked_nis);

CREATE TABLE IF NOT EXISTS public.contents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('article', 'video', 'pdf', 'quiz')),
  class_code TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  teacher_nip TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  author_uid TEXT NOT NULL,
  summary TEXT NOT NULL,
  article_body TEXT NOT NULL DEFAULT '',
  media_url TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  is_assignment BOOLEAN NOT NULL DEFAULT FALSE,
  max_points INTEGER NOT NULL DEFAULT 100,
  quiz_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  due_date TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contents_class_code ON public.contents (class_code);

CREATE TABLE IF NOT EXISTS public.submissions (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  content_title TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('article', 'video', 'pdf', 'quiz')),
  class_code TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  student_nis TEXT NOT NULL,
  student_name TEXT NOT NULL,
  student_uid TEXT NOT NULL,
  answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  answer_note TEXT NOT NULL DEFAULT '',
  auto_score INTEGER NOT NULL DEFAULT 0,
  reward_points INTEGER NOT NULL DEFAULT 0,
  teacher_feedback TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'graded')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  graded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_submissions_class_code ON public.submissions (class_code);
CREATE INDEX IF NOT EXISTS idx_submissions_student_nis ON public.submissions (student_nis);

CREATE TABLE IF NOT EXISTS public.attendance (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  class_code TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  student_nis TEXT NOT NULL,
  student_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Hadir', 'Izin', 'Sakit', 'Alpha')),
  note TEXT NOT NULL DEFAULT '',
  recorded_by_uid TEXT NOT NULL,
  teacher_nip TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attendance_class_code ON public.attendance (class_code);
CREATE INDEX IF NOT EXISTS idx_attendance_student_nis ON public.attendance (student_nis);

-- Row Level Security diaktifkan pada semua tabel (akses dikelola secara aman oleh server backend)
ALTER TABLE public.institution_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lms_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
