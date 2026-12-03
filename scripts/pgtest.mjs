import pg from 'pg';
for (const user of ['cloud_admin','admin']) {
  const c = new pg.Client({host:'ep-a399d7d0.db.mekodata.ai', port:20023, user, password: process.env.AMP_PG_PASSWORD, database:'postgres', ssl:{rejectUnauthorized:false}, connectionTimeoutMillis:15000});
  try { await c.connect(); const r = await c.query('select version(), current_user'); console.log(user, 'OK', JSON.stringify(r.rows[0])); await c.end(); } catch(e) { console.log(user, 'ERR', e.message); }
}
