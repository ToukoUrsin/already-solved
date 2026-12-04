import { q, pool } from '../lib/db.mjs';
const r = await q(process.argv[2]); console.log(JSON.stringify(r.rows)); await pool.end();