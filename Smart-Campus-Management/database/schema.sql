-- Smart Campus Management System: PostgreSQL schema
-- Run once against a newly-created database named smartcampus.
BEGIN;
SET client_encoding = 'UTF8';

CREATE TABLE users (
  id BIGSERIAL PRIMARY KEY,
  login_id TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Admin','Faculty')),
  name TEXT NOT NULL,
  phone TEXT,
  designation TEXT,
  office TEXT,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE departments (
  id BIGSERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT UNIQUE NOT NULL,
  hod TEXT,
  contact TEXT
);
CREATE TABLE faculty (
  id BIGSERIAL PRIMARY KEY,
  faculty_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  department TEXT REFERENCES departments(name) ON UPDATE CASCADE ON DELETE SET NULL,
  designation TEXT,
  email TEXT UNIQUE NOT NULL
);
CREATE TABLE students (
  id BIGSERIAL PRIMARY KEY,
  student_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  department TEXT REFERENCES departments(name) ON UPDATE CASCADE ON DELETE SET NULL,
  academic_year TEXT NOT NULL,
  semester TEXT NOT NULL,
  email TEXT UNIQUE
);
CREATE TABLE courses (
  id BIGSERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  department TEXT NOT NULL REFERENCES departments(name) ON UPDATE CASCADE ON DELETE RESTRICT,
  programme TEXT,
  subject TEXT NOT NULL,
  semester TEXT NOT NULL,
  faculty TEXT REFERENCES faculty(faculty_id) ON UPDATE CASCADE ON DELETE SET NULL,
  UNIQUE(department, programme, subject, semester)
);
CREATE TABLE notices (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('Faculty','Students','Everyone')),
  department TEXT,
  publish_date DATE NOT NULL DEFAULT CURRENT_DATE,
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE attendance (
  id BIGSERIAL PRIMARY KEY,
  date DATE NOT NULL,
  department TEXT NOT NULL REFERENCES departments(name) ON UPDATE CASCADE,
  semester TEXT NOT NULL,
  subject TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  faculty TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Review' CHECK (status IN ('Pending Review','Approved','Returned')),
  reason TEXT,
  UNIQUE(date, department, semester, subject, academic_year)
);
CREATE TABLE attendance_entries (
  attendance_id BIGINT NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE CASCADE,
  present BOOLEAN NOT NULL,
  remark TEXT,
  PRIMARY KEY(attendance_id, student_id)
);
CREATE TABLE marks (
  id BIGSERIAL PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE CASCADE,
  subject TEXT NOT NULL,
  assessment TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  semester TEXT NOT NULL,
  date DATE NOT NULL,
  max_marks NUMERIC(8,2) NOT NULL CHECK(max_marks > 0),
  marks NUMERIC(8,2) NOT NULL,
  remark TEXT,
  CHECK(marks BETWEEN 0 AND max_marks),
  UNIQUE(student_id, subject, assessment, academic_year, semester)
);
CREATE INDEX idx_students_class ON students(department, semester, academic_year);
CREATE INDEX idx_attendance_date_status ON attendance(date, status);
CREATE INDEX idx_attendance_entries_student ON attendance_entries(student_id);
CREATE INDEX idx_marks_student_year ON marks(student_id, academic_year, semester);
CREATE INDEX idx_courses_faculty ON courses(faculty, department, semester, subject);

-- Deliberately no demo faculty/student records. The administrator creates real accounts and records.
COMMIT;
