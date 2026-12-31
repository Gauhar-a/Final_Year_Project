
const { Pool } = require('pg');
const crypto = require('crypto');

const db = new Pool({
    connectionString: process.env.DATABASE_URL
});

const password = crypto.randomBytes(12).toString('base64url');
const salt = crypto.randomBytes(16).toString('hex');

const passwordHash =
    salt + ':' + crypto.scryptSync(password, salt, 64).toString('hex');

async function resetPassword() {
    try {
        const result = await db.query(
            `UPDATE users
             SET password_hash = $1,
                 must_change_password = TRUE
             WHERE login_id = $2 AND role = 'Faculty'
             RETURNING login_id, email`,
            [passwordHash, 'FAC001']
        );

        if (result.rowCount === 0) {
            console.log('Faculty account FAC001 was not found.');
        } else {
            console.log('Faculty password reset successfully.');
            console.log('Login ID:', result.rows[0].login_id);
            console.log('Email:', result.rows[0].email);
            console.log('New temporary password:', password);
        }
    } catch (error) {
        console.error('Reset failed:', error.message);
    } finally {
        await db.end();
    }
}

resetPassword();
