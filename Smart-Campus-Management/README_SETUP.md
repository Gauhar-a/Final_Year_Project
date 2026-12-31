# Smart Campus Management System — Setup

## Technology
- Frontend: HTML, CSS and vanilla JavaScript (no React / no Bootstrap)
- Backend: Node.js + Express
- Database: PostgreSQL (`pg` driver)
- Password storage: Node.js `crypto.scrypt` with a unique random salt
- Login: role-specific login with server-side sessions

## First-time setup (Windows)
1. Install Node.js LTS and PostgreSQL. Keep PostgreSQL's port at `5432` unless you deliberately chose another port.
2. Open pgAdmin and create a database named `smartcampus`.
3. In pgAdmin, select `smartcampus`, open Query Tool, open `database/schema.sql`, and execute it once.
4. Copy `.env.example` to `.env` in this project folder.
5. Edit `.env`:
   - `DATABASE_URL`: replace `YOURPASSWORD` with the PostgreSQL `postgres` user's password.
   - `SESSION_SECRET`: replace with a long random secret.
   - `ADMIN_EMAIL`: choose the Admin login email.
   - `ADMIN_PASSWORD`: choose the initial Admin password (at least 8 characters recommended).
6. Open a terminal in this project folder and run:
   ```bash
   npm install
   npm start
   ```
7. Open `http://localhost:3000`.

## Initial Admin account
On first successful server startup, the application creates the Admin user if it does not already exist. The login is the `ADMIN_EMAIL` value and the password is `ADMIN_PASSWORD`. Changing `.env` later does not reset an existing account password; use the in-app password change page.

## Creating Faculty accounts
1. Sign in as Admin.
2. Create a Faculty record with a unique Faculty ID and email address.
3. The system creates that Faculty login automatically and displays a one-time temporary password. Copy it and share it with the faculty member through a secure channel.
4. Faculty selects the Faculty role and signs in using their email address and the temporary password. Their Faculty ID also works as a login ID.
5. The faculty member must change the temporary password before using the portal.
6. Assign the faculty member to a subject/class by creating or editing a Course & Subject record and selecting that faculty member.
7. Add students with matching department, academic year and semester. Faculty will only be able to load students for classes/subjects assigned to them.

**Email delivery is not configured.** The app does not send credentials automatically. Admin must securely share the generated temporary password. Do not put passwords in public notices or ordinary email.

## Important
- Run `database/schema.sql` only once on a new empty database. It is a fresh-install schema, not an automatic migration for an existing database.
- Do not upload `.env` or share its contents.
- The included Express in-memory session store is suitable for local development/testing only. Before public/production deployment, configure a persistent session store, HTTPS, backups, rate limiting and an email/password-reset provider.
- Uploaded timetable PDF is stored locally in `uploads/timetable.pdf`; back up this folder.
- Use a real PDF file for timetable upload. The upload limit is 5 MB.
- The backend has not been connected to your local PostgreSQL instance from this environment. Complete the local setup and run functional tests before using real student/faculty data.
