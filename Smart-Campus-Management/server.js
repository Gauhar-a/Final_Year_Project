
const express = require('express'), session = require('express-session'), multer = require('multer');
const { Pool, types } = require('pg'), crypto = require('crypto'), fs = require('fs'), path = require('path');

types.setTypeParser(1082, v => v);

for (const k of ['DATABASE_URL', 'SESSION_SECRET', 'ADMIN_PASSWORD'])
  if (!process.env[k]) throw new Error('Missing ' + k + ' in .env');

const db = new Pool({ connectionString: process.env.DATABASE_URL });
const q = async (sql, p) => (await db.query(sql, p)).rows;

const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');

const verify = (pw, saved) => {
  const [salt, expectedHash] = saved.split(':');
  if (!salt || !expectedHash) return false;
  const actualHash = crypto.scryptSync(pw, salt, 64);
  const expectedBuffer = Buffer.from(expectedHash, 'hex');
  return actualHash.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualHash, expectedBuffer);
};

const addUser = (id, email, pw, role, name) => q(
  'INSERT INTO users(login_id,email,password_hash,role,name) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
  [id, email, hash(pw), role, name]
);

const tx = async fn => {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
};

const fail = (res, msg, code = 400) => res.status(code).json({ error: msg });

const app = express();

app.use(express.json());

app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

app.use(express.static(path.join(__dirname, 'FRONTEND')));


// LOGIN
app.post('/api/login', async (req, res) => {
  const { userId, password, role } = req.body;

  if (!userId || !password || !['Admin', 'Faculty'].includes(role)) {
    return fail(res, 'Enter your email or ID, password and account type.');
  }

  const [u] = await q(
    'SELECT * FROM users WHERE (login_id=$1 OR email=$1) AND role=$2',
    [userId, role]
  );

  // TEMPORARY LOGIN DIAGNOSTIC
  console.log("[LOGIN DEBUG]", {
    userId,
    role,
    userFound: !!u,
    databaseFlag: u?.must_change_password
  });

  if (!u) {
    return fail(res, 'Invalid ID, password or role.', 401);
  }

  // First-time faculty password setup through the existing login field
  if (u.role === 'Faculty' && u.must_change_password) {
    if (String(password).length < 8) {
      return fail(res, 'Password must contain at least 8 characters.');
    }

    await q(
      'UPDATE users SET password_hash=$1, must_change_password=FALSE WHERE id=$2',
      [hash(String(password)), u.id]
    );

  } else if (!verify(String(password), u.password_hash)) {
    return fail(res, 'Invalid ID, password or role.', 401);
  }

  req.session.regenerate(() => {
    req.session.user = {
      id: u.id,
      login_id: u.login_id,
      role: u.role,
      name: u.name
    };

    res.json({
      ...req.session.user,
      mustChangePassword: false
    });
  });
});

app.post('/api/logout', (req, res) =>
  req.session.destroy(() => res.json({}))
);


// AUTHENTICATION
app.use('/api', (req, res, next) =>
  req.session.user ? next() : fail(res, 'Please sign in.', 401)
);

app.use('/api', async (req, res, next) => {
  if (req.path === '/password' || req.path === '/me' || req.path === '/logout')
    return next();

  const [u] = await q(
    'SELECT must_change_password FROM users WHERE id=$1',
    [req.session.user.id]
  );

  if (u?.must_change_password)
    return fail(res, 'Complete your first-time password setup before continuing.', 403);

  next();
});

const only = role => (req, res, next) =>
  req.session.user.role === role ? next() : fail(res, role + ' only.', 403);

const admin = only('Admin');
const teacher = only('Faculty');


// DATABASE TABLES
const tables = {
  students: ['student_id', 'name', 'department', 'academic_year', 'semester', 'email'],
  faculty: ['faculty_id', 'name', 'department', 'designation', 'email'],
  departments: ['name', 'code', 'hod', 'contact'],
  courses: ['department', 'programme', 'subject', 'semester', 'faculty', 'code'],
  notices: ['title', 'audience', 'department', 'publish_date', 'details']
};


// CRUD OPERATIONS
for (const [t, cols] of Object.entries(tables)) {

  app.get('/api/' + t, async (req, res) => {
    let sql = `SELECT * FROM ${t} ORDER BY id`;

    if (t === 'departments') {
      sql = `SELECT d.*,
        (SELECT string_agg(name, ', ') FROM faculty WHERE department=d.name) AS members,
        (SELECT count(*) FROM students WHERE department=d.name) AS students
        FROM departments d ORDER BY name`;
    }

    if (t === 'notices' && req.session.user.role === 'Faculty') {
      sql = `SELECT * FROM notices
        WHERE audience IN ('Faculty','Everyone')
        AND (
          department IS NULL
          OR department='All Departments'
          OR department IN (
            SELECT department FROM faculty
            WHERE email=(SELECT email FROM users WHERE id=${req.session.user.id})
          )
        )
        ORDER BY id`;
    }

    if (t === 'students' && req.session.user.role === 'Faculty')
      return fail(res, 'Use your assigned class roster.', 403);

    if (t === 'courses' && req.session.user.role === 'Faculty') {
      sql = `SELECT * FROM courses
        WHERE faculty=$1
        ORDER BY id`;
    }

    if (t === 'faculty' && req.session.user.role === 'Faculty') {
      sql = `SELECT id,faculty_id,name,department,designation,email
        FROM faculty
        WHERE email=(SELECT email FROM users WHERE id=${req.session.user.id})`;
    }

    res.json(await q(
      sql,
      t === 'courses' && req.session.user.role === 'Faculty'
        ? [req.session.user.login_id]
        : undefined
    ));
  });


  const save = async (req, res) => {
    const { id } = req.params;

    if (t === 'notices')
      req.body.publish_date ||= new Date().toISOString().slice(0, 10);

    const vals = cols.map(c => req.body[c] || null);

    const [old] = id
      ? await q(`SELECT * FROM ${t} WHERE id=$1`, [id])
      : [];

    const sql = id
      ? `UPDATE ${t} SET ${cols.map((c, i) => `${c}=$${i + 1}`)}
         WHERE id=$${cols.length + 1} RETURNING *`
      : `INSERT INTO ${t}(${cols})
         VALUES(${cols.map((_, i) => '$' + (i + 1))}) RETURNING *`;

    const [row] = await q(sql, id ? [...vals, id] : vals);

    if (t === 'faculty' && row) {
      if (old) {
        await q(
          `UPDATE users SET login_id=$1,name=$2,email=$3
           WHERE login_id=$4 AND role='Faculty'`,
          [row.faculty_id, row.name, row.email, old.faculty_id]
        );

      } else {
        const setupPassword = crypto.randomBytes(32).toString('hex');

        await q(
          `INSERT INTO users(login_id,email,password_hash,role,name,must_change_password)
           VALUES($1,$2,$3,'Faculty',$4,TRUE)`,
          [row.faculty_id, row.email, hash(setupPassword), row.name]
        );

        return res.json(row);
      }
    }

    res.json(row || {});
  };


  app.post('/api/' + t, admin, save);
  app.put(`/api/${t}/:id`, admin, save);

  app.delete(`/api/${t}/:id`, admin, async (req, res) => {
    const [row] = await q(
      `DELETE FROM ${t} WHERE id=$1 RETURNING *`,
      [req.params.id]
    );

    if (t === 'faculty' && row) {
      await q(
        `DELETE FROM users WHERE login_id=$1 AND role='Faculty'`,
        [row.faculty_id]
      );
    }

    res.json({});
  });
}


// ASSIGNMENT
app.post('/api/assign', admin, async (req, res) => {
  const { type, department, who } = req.body;

  const t = type === 'faculty' ? 'faculty' : 'students';
  const key = type === 'faculty' ? 'faculty_id' : 'student_id';

  const rows = await q(
    `UPDATE ${t} SET department=$1
     WHERE ${key}=$2
     OR (name=$2 AND (SELECT count(*) FROM ${t} WHERE name=$2)=1)
     RETURNING id`,
    [department, who]
  );

  rows.length
    ? res.json({})
    : fail(res, 'No single match. Enter the ID.');
});


// CHECK ASSIGNED CLASS
const assigned = async req =>
  (await q(
    `SELECT 1 FROM courses
     WHERE faculty=$1 AND department=$2 AND semester=$3 AND subject=$4`,
    [
      req.session.user.login_id,
      req.body.department,
      req.body.semester,
      req.body.subject
    ]
  )).length > 0;


// ATTENDANCE SUBMISSION
app.post('/api/attendance', teacher, async (req, res) => {
  const b = req.body;

  if (!await assigned(req))
    return fail(res, 'That subject and class are not assigned to you.', 403);

  if (!Array.isArray(b.rows) || !b.rows.length)
    return fail(res, 'Select at least one student.');

  const saved = await tx(async c => {

    for (const r of b.rows) {
      const { rows: eligible } = await c.query(
        `SELECT 1 FROM students
         WHERE student_id=$1 AND department=$2 AND semester=$3 AND academic_year=$4`,
        [r.student_id, b.department, b.semester, b.academic_year]
      );

      if (!eligible.length)
        throw Object.assign(
          new Error('A submitted student is outside this assigned class.'),
          { statusCode: 403 }
        );
    }

    const { rows: [a] } = await c.query(
      `INSERT INTO attendance(date,department,semester,subject,academic_year,faculty)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(date,department,semester,subject,academic_year)
       DO UPDATE SET status='Pending Review', reason=NULL, faculty=$6
       WHERE attendance.status='Returned'
       RETURNING id`,
      [
        b.date,
        b.department,
        b.semester,
        b.subject,
        b.academic_year,
        req.session.user.login_id
      ]
    );

    if (!a) return false;

    await c.query(
      'DELETE FROM attendance_entries WHERE attendance_id=$1',
      [a.id]
    );

    for (const r of b.rows) {
      await c.query(
        'INSERT INTO attendance_entries VALUES($1,$2,$3,$4)',
        [a.id, r.student_id, r.value === 'Present', r.remark]
      );
    }

    return true;
  });

  saved
    ? res.json({})
    : fail(res, 'Attendance for this class and date is already submitted.');
});


// VIEW ATTENDANCE
app.get('/api/attendance', async (req, res) => {
  const me = req.session.user;

  res.json(await q(
    `SELECT a.*,
      count(*) FILTER (WHERE e.present) AS present,
      count(*) FILTER (WHERE NOT e.present) AS absent
     FROM attendance a
     JOIN attendance_entries e ON e.attendance_id=a.id
     WHERE $1='Admin' OR a.faculty=$2
     GROUP BY a.id
     ORDER BY a.date DESC`,
    [me.role, me.login_id]
  ));
});


// FACULTY CLASSES
app.get('/api/faculty/classes', teacher, async (req, res) =>
  res.json(await q(
    `SELECT DISTINCT department, semester, subject, code
     FROM courses
     WHERE faculty=$1
     ORDER BY department,semester,subject`,
    [req.session.user.login_id]
  ))
);


// FACULTY STUDENTS
app.get('/api/faculty/students', teacher, async (req, res) => {
  const {
    department = '',
    semester = '',
    academic_year = '',
    subject = ''
  } = req.query;

  const ok = await q(
    `SELECT 1 FROM courses
     WHERE faculty=$1 AND department=$2 AND semester=$3 AND subject=$4`,
    [req.session.user.login_id, department, semester, subject]
  );

  if (!ok.length)
    return fail(res, 'This class or subject is not assigned to your account.', 403);

  res.json(await q(
    `SELECT student_id,name,department,academic_year,semester,email
     FROM students
     WHERE department=$1 AND semester=$2 AND academic_year=$3
     ORDER BY name`,
    [department, semester, academic_year]
  ));
});


// INDIVIDUAL STUDENT ATTENDANCE
app.get('/api/faculty/student-attendance/:studentId', teacher, async (req, res) => {
  const rows = await q(
    `SELECT a.date,a.department,a.semester,a.subject,e.present,e.remark
     FROM attendance_entries e
     JOIN attendance a ON a.id=e.attendance_id
     JOIN courses c
       ON c.department=a.department
       AND c.semester=a.semester
       AND c.subject=a.subject
       AND c.faculty=$2
     WHERE e.student_id=$1 AND a.status='Approved'
     ORDER BY a.date DESC`,
    [req.params.studentId, req.session.user.login_id]
  );

  res.json(rows);
});


// ADMIN ATTENDANCE SUMMARY
app.get('/api/attendance/summary', admin, async (req, res) =>
  res.json(await q(
    `SELECT s.student_id,s.name,s.department,s.academic_year,s.semester,
      count(*) AS held,
      count(*) FILTER (WHERE e.present) AS present
     FROM students s
     JOIN attendance_entries e USING(student_id)
     JOIN attendance a
       ON a.id=e.attendance_id AND a.status='Approved'
     GROUP BY s.id`
  ))
);


// APPROVE OR RETURN ATTENDANCE
app.put('/api/attendance/:id', admin, async (req, res) => {
  const { status, reason } = req.body;

  if (!['Approved', 'Returned'].includes(status) ||
      (status === 'Returned' && !reason)) {
    return fail(res, 'Enter a reason to return attendance.');
  }

  await q(
    'UPDATE attendance SET status=$1, reason=$2 WHERE id=$3',
    [status, reason || null, req.params.id]
  );

  res.json({});
});


// MARKS
app.post('/api/marks', teacher, async (req, res) => {
  const b = req.body;

  if (!await assigned(req))
    return fail(res, 'That subject and class are not assigned to you.', 403);

  if (!Array.isArray(b.rows) || !b.rows.length)
    return fail(res, 'Select at least one student.');

  await tx(async c => {

    for (const r of b.rows) {
      const { rows: eligible } = await c.query(
        `SELECT 1 FROM students
         WHERE student_id=$1 AND department=$2 AND semester=$3 AND academic_year=$4`,
        [r.student_id, b.department, b.semester, b.academic_year]
      );

      if (!eligible.length)
        throw Object.assign(
          new Error('A submitted student is outside this assigned class.'),
          { statusCode: 403 }
        );
    }

    for (const r of b.rows) {
      await c.query(
        `INSERT INTO marks(student_id,subject,assessment,academic_year,semester,date,max_marks,marks,remark)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT(student_id,subject,assessment,academic_year,semester)
         DO UPDATE SET date=$6,max_marks=$7,marks=$8,remark=$9`,
        [
          r.student_id,
          b.subject,
          b.assessment,
          b.academic_year,
          b.semester,
          b.date,
          b.max_marks,
          r.value,
          r.remark
        ]
      );
    }
  });

  res.json({});
});


// REPORTS
app.get('/api/report', admin, async (req, res) => {
  const {
    department = '',
    year = '',
    semester = ''
  } = req.query;

  const rows = await q(
    `SELECT
       s.student_id,
       s.name,
       s.department,
       m.academic_year,
       m.semester,
       ROUND(SUM(m.marks), 1) AS total_marks,
       ROUND(SUM(m.max_marks), 1) AS maximum_marks,
       ROUND(
         100.0 * SUM(m.marks) /
         NULLIF(SUM(m.max_marks), 0), 1
       ) AS score,
       CASE
         WHEN 100.0 * SUM(m.marks) /
              NULLIF(SUM(m.max_marks), 0) >= 40
         THEN 'Pass'
         ELSE 'Fail'
       END AS result
     FROM students s
     JOIN marks m ON m.student_id = s.student_id
     WHERE ($1 = '' OR s.department = $1)
       AND ($2 = '' OR m.academic_year = $2)
       AND ($3 = '' OR m.semester = $3)
     GROUP BY
       s.id,
       s.student_id,
       s.name,
       s.department,
       m.academic_year,
       m.semester
     ORDER BY score DESC, s.student_id`,
    [department, year, semester]
  );

  res.json(rows);
});


// REPORT CHART ANALYTICS
app.get('/api/report/analytics', admin, async (req, res) => {
  const [distribution, performance] = await Promise.all([
    q(
      `SELECT
         d.name AS department,
         COUNT(s.id)::int AS student_count
       FROM departments d
       LEFT JOIN students s ON s.department = d.name
       GROUP BY d.id, d.name
       ORDER BY d.name`
    ),
    q(
      `WITH student_scores AS (
         SELECT
           s.student_id,
           s.department,
           m.academic_year,
           m.semester,
           100.0 * SUM(m.marks) / NULLIF(SUM(m.max_marks), 0) AS percentage
         FROM students s
         JOIN marks m ON m.student_id = s.student_id
         GROUP BY s.student_id, s.department, m.academic_year, m.semester
       )
       SELECT
         d.name AS department,
         ROUND(AVG(ss.percentage), 1) AS average_percentage
       FROM departments d
       LEFT JOIN student_scores ss ON ss.department = d.name
       GROUP BY d.id, d.name
       ORDER BY d.name`
    )
  ]);

  res.json({ distribution, performance });
});


// DASHBOARD STATISTICS
app.get('/api/stats', admin, async (req, res) =>
  res.json((await q(
    `SELECT
      (SELECT count(*) FROM students) AS students,
      (SELECT count(*) FROM faculty) AS faculty,
      (SELECT count(*) FROM departments) AS departments,
      (SELECT COALESCE(
        round(100.0*count(*) FILTER (WHERE present)/NULLIF(count(*),0)),0
      ) FROM attendance_entries) AS attendance`
  ))[0])
);


// PROFILE
app.get('/api/me', async (req, res) =>
  res.json((await q(
    'SELECT name,email,phone,designation,office,role FROM users WHERE id=$1',
    [req.session.user.id]
  ))[0])
);

app.put('/api/me', admin, async (req, res) => {
  const { name, email, phone, designation, office } = req.body;

  await q(
    'UPDATE users SET name=$1,email=$2,phone=$3,designation=$4,office=$5 WHERE id=$6',
    [name, email, phone, designation, office, req.session.user.id]
  );

  res.json({});
});


// CHANGE PASSWORD
app.put('/api/password', async (req, res) => {
  const { current, next } = req.body;

  const [u] = await q(
    'SELECT password_hash FROM users WHERE id=$1',
    [req.session.user.id]
  );

  if (!verify(String(current), u.password_hash))
    return fail(res, 'Current password is wrong.');

  if (String(next).length < 8)
    return fail(res, 'Use at least 8 characters.');

  await q(
    'UPDATE users SET password_hash=$1,must_change_password=FALSE WHERE id=$2',
    [hash(next), req.session.user.id]
  );

  res.json({});
});


// TIMETABLE PDF
const pdf = path.join(__dirname, 'uploads', 'timetable.pdf');

fs.mkdirSync(path.dirname(pdf), { recursive: true });

const upload = multer({
  dest: path.dirname(pdf),
  limits: { fileSize: 5e6 },
  fileFilter: (req, f, cb) => cb(null, f.mimetype === 'application/pdf')
});

app.post('/api/timetable', admin, upload.single('pdf'), (req, res) => {
  if (!req.file)
    return fail(res, 'Choose a PDF file.');

  fs.renameSync(req.file.path, pdf);
  res.json({});
});

app.get('/api/timetable', (req, res) => {
  if (!fs.existsSync(pdf))
    return fail(res, 'No timetable uploaded yet.', 404);

  req.query.download ? res.download(pdf) : res.sendFile(pdf);
});


// ERROR HANDLING
app.use((e, req, res, next) => {
  console.error(e);

  fail(
    res,
    e.statusCode
      ? e.message
      : e.code === '23505'
        ? 'That record already exists.'
        : e.code === '23503'
          ? 'This record is linked to other records.'
          : 'Request failed. Check the values.',
    e.statusCode || 400
  );
});


// START SERVER
(async () => {
  await addUser(
    'admin',
    process.env.ADMIN_EMAIL || 'admin@smartcampus.edu',
    process.env.ADMIN_PASSWORD,
    'Admin',
    'Administrator'
  );

  app.listen(
    Number(process.env.PORT || 3000),
    () => console.log(
      `Smart Campus running at http://localhost:${process.env.PORT || 3000}`
    )
  );
})().catch(err => {
  console.error('Startup failed:', err);
  process.exit(1);
});
