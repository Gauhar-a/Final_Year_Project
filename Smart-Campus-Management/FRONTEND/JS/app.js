
(async () => {
const page = location.pathname.split('/').pop();
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const td = v => `<td>${esc(v)}</td>`;
const inputs = el => $$('input,select,textarea', el);
const val = e => /^(Select|All)/.test(e.value) ? '' : e.value.trim();

async function api(url, method = 'GET', body) {
  const r = await fetch('/api/' + url, {
    method,
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body)
  });
  const d = await r.json().catch(() => ({}));

  if (r.status === 401) location.href = 'index.html';
  if (!r.ok) {
    alert(d.error || 'Request failed');
    throw new Error(d.error);
  }
  return d;
}

const me = await api('me');

if ((me.role === 'Faculty') !== page.startsWith('faculty-'))
  return location.replace(me.role === 'Faculty' ? 'faculty-home.html' : 'admin.html');

$$('a[href="index.html"]').forEach(a => a.onclick = async e => {
  e.preventDefault();
  await api('logout', 'POST');
  location.href = 'index.html';
});

const isSettingsPage = page.endsWith('settings.html');

const [depts, staff] = isSettingsPage
  ? [[], []]
  : await Promise.all([
      api('departments'),
      me.role === 'Admin' ? api('faculty') : Promise.resolve([])
    ]);

function fillLists(root = document) {
  $$('.field', root).forEach(f => {
    const label = $('label', f)?.textContent || '';
    const s = $('select', f);

    const isFaculty = /Faculty|Head/.test(label);
    const list = isFaculty ? staff : /Department/.test(label) ? depts : null;

    if (!s || !list) return;

    const first = s.options[0]?.text || '';

    s.innerHTML = (/^(Select|All)/.test(first)
      ? `<option value="">${esc(first)}</option>`
      : '') + list.map(x => {
        const value = isFaculty ? x.faculty_id : x.name;
        return `<option value="${esc(value)}">${esc(x.name)}</option>`;
      }).join('');
  });
}
fillLists();

function crud(name, cols, form, tbody, cells, after = () => {}) {
  const els = inputs(form).slice(0, cols.length), btn = $('.primary-btn', form);
  let rows = [], id = null;

  const load = async () => {
    rows = await api(name);
    tbody.innerHTML = rows.map((r, i) => `<tr data-id="${r.id}">${cells(r, i).map(td).join('')}<td>
      <button type="button" class="secondary-btn edit-btn">Edit</button>
      <button type="button" class="danger-btn delete-btn">Delete</button></td></tr>`).join('');
    after();
  };

  btn.textContent = 'Save';

  btn.onclick = async () => {
    await api(
      id ? `${name}/${id}` : name,
      id ? 'PUT' : 'POST',
      Object.fromEntries(cols.map((c, i) => [c, val(els[i])]))
    );

    id = null;
    els.forEach(e => e.tagName === 'SELECT' ? e.selectedIndex = 0 : e.value = '');
    load();
  };

  tbody.onclick = async e => {
    const r = rows.find(x => x.id == e.target.closest('tr')?.dataset.id);
    if (!r) return;

    if (e.target.matches('.edit-btn')) {
      id = r.id;
      form.hidden = false;
      els.forEach((el, i) => el.value = r[cols[i]] ?? '');
      form.scrollIntoView();
    } else if (e.target.matches('.delete-btn') && confirm('Delete this record?')) {
      await api(`${name}/${r.id}`, 'DELETE');
      load();
    }
  };

  load();
}

// STUDENT MANAGEMENT
if (page === 'student.html') {
  const updateStudentSummary = async () => {
    const [studentRecords, departmentRecords] = await Promise.all([
      api('students'),
      api('departments')
    ]);

    const cards = $$('.stat-strip .mini-stat');

    // Total registered students
    if (cards[0]) {
      const value = $('strong', cards[0]);
      if (value) value.textContent = studentRecords.length;
    }

    // Total registered departments
    if (cards[1]) {
      const value = $('strong', cards[1]);
      if (value) value.textContent = departmentRecords.length;
    }

    // Latest academic year found in student records
    const academicYears = studentRecords
      .map(student => student.academic_year)
      .filter(year => year && String(year).trim() !== '')
      .sort((a, b) => {
        const startA = Number(String(a).match(/\d{4}/)?.[0] || 0);
        const startB = Number(String(b).match(/\d{4}/)?.[0] || 0);
        return startB - startA;
      });

    if (cards[2]) {
      const value = $('strong', cards[2]);
      if (value) value.textContent = academicYears[0] || '—';
    }
  };

  crud(
    'students',
    ['student_id', 'name', 'department', 'academic_year', 'semester', 'email'],
    $('#student-form'),
    $('tbody'),
    r => [r.student_id, r.name, r.department, r.academic_year, r.semester, r.email],
    () => {
      updateStudentSummary().catch(error =>
        console.error('Could not update student summary cards:', error)
      );
    }
  );
}

if (page === 'course.html')
  crud('courses',
    ['department', 'programme', 'subject', 'semester', 'faculty', 'code'],
    $('#course-form'), $('tbody'),
    r => [r.code, r.department, r.programme, r.subject, r.semester, r.faculty]
  );

if (page === 'faculty.html') {
  const form = document.createElement('div');
  form.className = 'panel';
  form.hidden = true;

  form.innerHTML = '<div class="form-grid">' +
    ['Faculty ID', 'Name', 'Department', 'Designation', 'Email'].map(l =>
      `<div class="field"><label>${l}</label>${l === 'Department'
        ? '<select><option>Select department</option></select>'
        : '<input>'}</div>`
    ).join('') +
    '</div><button type="button" class="primary-btn">Save</button>';

  $('.faculty-controls').before(form);
  fillLists(form);

  $('.add-faculty-btn').onclick = () => form.hidden = !form.hidden;

  const search = $('#facultySearch'), dept = $('#departmentFilter');

  const filter = () => $$('.faculty-table tbody tr').forEach(tr =>
    tr.hidden = !(
      tr.textContent.toLowerCase().includes(search.value.toLowerCase()) &&
      (!dept.value || tr.cells[3].textContent === dept.value)
    )
  );

  search.oninput = dept.onchange = filter;

  $('.reset-btn').onclick = () => {
    search.value = dept.value = '';
    filter();
  };

  // Load live database values into the three faculty summary cards.
  const updateFacultySummary = async () => {
    const [facultyRecords, departmentRecords, courseRecords] =
      await Promise.all([
        api('faculty'),
        api('departments'),
        api('courses')
      ]);

    const setCardValue = (heading, value) => {
      const headingElement = $$('h2, h3, h4, span, label').find(element =>
        element.textContent.trim() === heading
      );

      const card = headingElement?.closest(
        '.stat-card, .mini-stat, .summary-card, .stat-item, .stat-box'
      ) || headingElement?.parentElement;

      const valueElement = card?.querySelector(
        'strong, p, .stat-value, .value'
      );

      if (valueElement) valueElement.textContent = value;
    };

    const assignedCourses = courseRecords.filter(course =>
      String(course.faculty ?? '').trim() !== ''
    ).length;

    setCardValue('Total Faculty', facultyRecords.length);
    setCardValue('Departments', departmentRecords.length);
    setCardValue('Assigned Courses', assignedCourses);
  };

  crud('faculty',
    ['faculty_id', 'name', 'department', 'designation', 'email'],
    form, $('.faculty-table tbody'),
    (r, i) => [i + 1, r.faculty_id, r.name, r.department, r.designation, r.email],
    () => {
      filter();
      updateFacultySummary().catch(error =>
        console.error('Could not update faculty summary cards:', error)
      );
    }
  );
}

if (page === 'department.html') {
  crud('departments',
    ['name', 'code', 'hod', 'contact'],
    $('.panel'), $('tbody'),
    r => [r.code, r.name, r.hod, r.members, r.students]
  );

  $$('.module-grid .panel').forEach((p, i) =>
    $('button', p).onclick = async () => {
      const [d, who] = inputs(p);
      await api('assign', 'POST', {
        type: i ? 'students' : 'faculty',
        department: val(d),
        who: val(who)
      });
      location.reload();
    }
  );

  $$('.panel').at(-1).remove();
}

if (page.endsWith('notices.html')) {
  const panels = $$('.panel'), list = panels.at(-1), isAdmin = me.role === 'Admin';

  if (isAdmin) {
    const els = inputs(panels[0]);
    const keys = ['title', 'audience', 'department', 'publish_date', 'details'];

    $('button', panels[0]).onclick = async () => {
      await api('notices', 'POST',
        Object.fromEntries(keys.map((k, i) => [
          k, val(els[i]) || (k === 'department' ? 'All Departments' : '')
        ]))
      );
      location.reload();
    };
  }

  list.innerHTML = '<h2>Published Notices</h2>' +
    (await api('notices')).reverse().map(n =>
      `<article class="notice-item"><h3>${esc(n.title)}</h3>
      <p>${esc(n.details)}</p>
      <p class="muted">Audience: ${esc(n.audience)} · ${esc(n.department)} · ${esc(n.publish_date)}</p>
      ${isAdmin ? `<button type="button" class="danger-btn" data-id="${n.id}">Delete</button>` : ''}
      </article>`
    ).join('');

  list.onclick = async e => {
    if (e.target.dataset.id && confirm('Delete notice?')) {
      await api('notices/' + e.target.dataset.id, 'DELETE');
      location.reload();
    }
  };
}

if (page === 'faculty-attendance.html' || page === 'faculty-reports.html') {
  const att = page === 'faculty-attendance.html';
  const [info, sheet] = $$('.panel');
  const f = inputs(info), tbody = $('tbody', sheet);

  const dept = f[0], sem = f[1], year = f[4];
  let students = [];

  const load = async () => {
    if (!val(dept) || !val(sem) || !val(year) || !val(f[2])) {
      tbody.innerHTML = '';
      return;
    }

    students = await api('faculty/students?' +
      new URLSearchParams({
        department: val(dept),
        semester: val(sem),
        academic_year: val(year),
        subject: val(f[2])
      })
    );

    tbody.innerHTML = students
      .map(s => `<tr data-id="${esc(s.student_id)}">
        ${td(s.student_id)}${td(s.name)}
        <td>${att
          ? '<select><option>Present</option><option>Absent</option></select>'
          : '<input class="filter-input" type="number" min="0">'}
        </td>
        <td><input class="filter-input"></td>
      </tr>`).join('');
  };

  [dept, sem, f[2], year].forEach(e => e.addEventListener('change', load));
  load().catch(err => console.error(err));

  $('button', sheet).onclick = async () => {
    const rows = $$('tr', tbody).map(tr => {
      const [a, b] = inputs(tr);
      return {
        student_id: tr.dataset.id,
        value: a.value,
        remark: b.value
      };
    }).filter(r => r.value !== '');

    if (!rows.length)
      return alert('No students loaded for this department, class and year.');

    const base = {
      department: val(dept),
      semester: val(sem),
      subject: val(f[2]),
      academic_year: val(year),
      rows
    };

    await api(att ? 'attendance' : 'marks', 'POST',
      att
        ? { ...base, date: f[3].value }
        : {
            ...base,
            assessment: f[3].value,
            date: f[5].value,
            max_marks: f[6].value
          }
    );

    alert('Submitted.');
  };

  if (att) {
    const back = (await api('attendance')).filter(a => a.status === 'Returned');
    if (back.length)
      $('.readonly-note').textContent =
        'Returned for correction: ' +
        back.map(a => `${a.date} ${a.subject} (${a.reason})`).join('; ');
  }
}

if (page === 'attendance.html') {
  const [one, filt, sub, note] = $$('.panel');
  const one_in = inputs(one);

  const [summary, all] = await Promise.all([
    api('attendance/summary'),
    api('attendance')
  ]);

  const pct = (p, t) => t ? Math.round(100 * p / t) + '%' : '0%';

  const drawOne = () => {
    const [t, d, y, c] = one_in.map(val);

    $('tbody', one).innerHTML = summary.filter(s =>
      (s.student_id + ' ' + s.name).toLowerCase().includes(t.toLowerCase()) &&
      (!d || s.department === d) &&
      (!y || s.academic_year === y) &&
      (!c || s.semester === c)
    ).map(s =>
      `<tr>${[
        s.student_id, s.name, s.department, s.held,
        s.present, s.held - s.present, pct(s.present, s.held)
      ].map(td).join('')}</tr>`
    ).join('');
  };

  const drawSub = () => {
    const [d, c, from, to] = inputs(filt).map(val);

    $('tbody', sub).innerHTML = all.filter(a =>
      (!d || a.department === d) &&
      (!c || a.semester === c) &&
      (!from || a.date >= from) &&
      (!to || a.date <= to)
    ).map(a =>
      `<tr data-id="${a.id}">${[
        a.date, a.department, a.semester, a.subject,
        a.faculty, a.present, a.absent,
        pct(+a.present, +a.present + +a.absent), a.status
      ].map(td).join('')}
      <td>${a.status === 'Pending Review'
        ? '<button type="button" class="primary-btn" data-s="Approved">Approve</button> <button type="button" class="danger-btn" data-s="Returned">Return</button>'
        : ''}
      </td></tr>`
    ).join('');
  };

  one_in.forEach(e => e.oninput = drawOne);
  $('button', filt).onclick = drawSub;

  sub.onclick = async e => {
    const status = e.target.dataset.s;
    if (!status) return;

    await api('attendance/' + e.target.closest('tr').dataset.id, 'PUT', {
      status,
      reason: $('textarea', note).value
    });

    location.reload();
  };

  const sum = k => summary.reduce((n, s) => n + +s[k], 0);

  $$('.mini-stat strong').forEach((el, i) =>
    el.textContent = [
      pct(sum('present'), sum('held')),
      all.length,
      all.filter(a => a.status === 'Pending Review').length
    ][i]
  );

  drawOne();
  drawSub();
}

if (page === 'reports.html') {
  const panels = $$('.panel');
  const filterPanel = panels.find(panel =>
    $('h2', panel)?.textContent.trim() === 'Student List Filters'
  ) || panels[0];

  const list = panels.find(panel =>
    $('h2', panel)?.textContent.trim() === 'Filtered Student List'
  ) || panels.at(-1);

  const f = inputs(filterPanel);
  const tbody = $('tbody', list);
  const generateButton = $('button', filterPanel);

  if (tbody) tbody.innerHTML = '';

  const headers = $$('thead th', list);
  if (headers.length && headers.at(-1)?.textContent.trim() === 'Academic Year') {
    headers.at(-1).remove();
  }

  if (generateButton && tbody) {
    generateButton.addEventListener('click', async () => {
      try {
        const [department, year, semester, min, max, result] = f.map(val);

        generateButton.disabled = true;
        generateButton.textContent = 'Loading...';

        const params = new URLSearchParams({ department, year, semester });
        const rows = await api('report?' + params);

        const filteredRows = rows.filter(r => {
          const marks = Number(r.total_marks);
          const percentage = Number(r.score);
          const status = percentage >= 40 ? 'Pass' : 'Fail';

          return Number.isFinite(marks) &&
            (!min || marks >= Number(min)) &&
            (!max || marks <= Number(max)) &&
            (!result || status === result);
        });

        tbody.innerHTML = filteredRows.map(r =>
          `<tr>${[
            r.student_id,
            r.name,
            r.department,
            r.academic_year,
            `${Number(r.total_marks)} / ${Number(r.maximum_marks)}`,
            Number(r.score) >= 40 ? 'Pass' : 'Fail'
          ].map(td).join('')}</tr>`
        ).join('');

        if (!filteredRows.length) {
          const colCount = $$('thead th', list).length || 6;
          tbody.innerHTML =
            `<tr><td colspan="${colCount}">No matching student records found.</td></tr>`;
        }
      } catch (error) {
        console.error('Could not generate student report:', error);
      } finally {
        generateButton.disabled = false;
        generateButton.textContent = 'Generate Student List (Preview)';
      }
    });
  }

  // Load real department analytics and draw both charts.
  try {
    const analytics = await api('report/analytics');
    const distribution = analytics.distribution || [];
    const performance = analytics.performance || [];

    const palette = [
      '#244f7d',
      '#4f91b8',
      '#9db8cc',
      '#d8e2e9',
      '#6d8f75',
      '#b58b55',
      '#8876a8',
      '#b96c6c'
    ];

    const pie = $('.pie');
    const legend = $('.legend');

    if (pie && legend) {
      const totalStudents = distribution.reduce(
        (sum, item) => sum + Number(item.student_count || 0),
        0
      );

      let currentAngle = 0;

      const segments = distribution
        .map((item, index) => {
          const count = Number(item.student_count || 0);

          const percentage = totalStudents
            ? count / totalStudents * 100
            : 0;

          const start = currentAngle;
          currentAngle += percentage;

          return {
            department: item.department,
            count,
            percentage,
            start,
            end: currentAngle,
            color: palette[index % palette.length]
          };
        })
        .filter(item => item.count > 0);

      pie.style.background = segments.length
        ? `conic-gradient(${segments.map(item =>
            `${item.color} ${item.start}% ${item.end}%`
          ).join(', ')})`
        : '#e5e7eb';

      pie.setAttribute(
        'aria-label',
        totalStudents
          ? `Student distribution for ${totalStudents} students`
          : 'No students have been registered yet'
      );

      legend.innerHTML = distribution.length
        ? distribution.map((item, index) => {
            const count = Number(item.student_count || 0);

            const percentage = totalStudents
              ? (count / totalStudents * 100).toFixed(1)
              : '0.0';

            const color = palette[index % palette.length];

            return `<li>
              <i class="dot" style="background:${color}"></i>
              ${esc(item.department)} — ${count} (${percentage}%)
            </li>`;
          }).join('')
        : '<li>No departments have been registered.</li>';
    }

    const barChart = $('.bar-chart');

    if (barChart) {
      barChart.innerHTML = performance.length
        ? performance.map((item, index) => {
            const average = item.average_percentage === null
              ? null
              : Number(item.average_percentage);

            const height = average === null
              ? 0
              : Math.max(0, Math.min(100, average));

            const displayValue = average === null
              ? 'N/A'
              : `${average.toFixed(1)}%`;

            return `<div class="bar"
              style="height:${height}%;background:${palette[index % palette.length]}"
              title="${esc(item.department)}: ${esc(displayValue)}">
              <strong class="bar-value">${esc(displayValue)}</strong>
              <span>${esc(item.department)}</span>
            </div>`;
          }).join('')
        : '<p class="muted">No department performance records available.</p>';

      const chartNote = barChart.parentElement.querySelector('.muted');

      if (chartNote) {
        chartNote.textContent =
          'Average student percentage based on submitted marks.';
      }
    }
  } catch (error) {
    console.error('Could not load report chart analytics:', error);
  }
}

if (page === 'admin.html') {
  const s = await api('stats');
  $$('.stat-card p').forEach((p, i) =>
    p.textContent = [
      s.students, s.faculty, s.departments, s.attendance + '%'
    ][i]
  );
}

if (page === 'profile.html') {
  const els = inputs($('.form-grid'));
  const keys = ['name', 'email', 'phone', 'designation', 'office'];

  els.forEach((e, i) => e.value = me[keys[i]] ?? '');

  $('.primary-btn').onclick = async () => {
    await api('me', 'PUT',
      Object.fromEntries(keys.map((k, i) => [k, els[i].value]))
    );
    alert('Profile saved.');
  };
}

if (page.endsWith('settings.html')) {
  const passwordFields = $$('input[type=password]');
  const button = $('.primary-btn');

  if (button && passwordFields.length >= 3) {
    button.onclick = async () => {
      try {
        const [current, next, again] = passwordFields.map(e => e.value);

        if (!current || !next || !again)
          return alert('Please fill in all password fields.');

        if (next !== again)
          return alert('New passwords do not match.');

        await api('password', 'PUT', { current, next });

        alert('Password updated successfully.');
        passwordFields.forEach(e => e.value = '');
        location.reload();
      } catch (error) {
        console.error('Password update failed:', error);
      }
    };
  }
}

if (page.endsWith('timetable.html')) {
  $$('a[href="#"]').forEach(a => {
    a.href = '/api/timetable' +
      (/^\s*Download/.test(a.textContent) ? '?download=1' : '');
    a.target = '_blank';
  });

  const file = $('#timetable-pdf');

  if (file) $('.primary-btn').onclick = async () => {
    if (!file.files[0])
      return alert('Choose a PDF first.');

    const body = new FormData();
    body.append('pdf', file.files[0]);

    const r = await fetch('/api/timetable', {
      method: 'POST',
      body
    });

    alert(r.ok
      ? 'Timetable uploaded.'
      : 'Upload failed (PDF only, max 5 MB).'
    );
  };
}

})();
