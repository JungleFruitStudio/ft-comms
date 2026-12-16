// POST /api/backup   puts a copy of everything in FT Comms into its own Cloudflare R2 bucket, as one gzipped JSON file.
// Called every night by the database's timer (header x-ftc-cron) at 04:00 and 05:00 UTC; only the run that lands on
// midnight in New York goes ahead, so it's midnight all year round. An admin can also start one from Settings.
// The database hands over the data (ftc_backup_dump) and keeps the result (ftc_backup_done -> ftc_settings 'backup').
// Each backup is a new file (ft-comms/<year>/<date>_<time>.json.gz), so a bucket that locks its files never needs to
// overwrite anything.
// Env (Vercel): R2_BACKUP_ACCOUNT_ID, R2_BACKUP_ACCESS_KEY_ID, R2_BACKUP_SECRET_ACCESS_KEY, R2_BACKUP_BUCKET.
const crypto = require('crypto');
const zlib = require('zlib');
const { rpc, person, readJson, send } = require('./_lib');

const TZ = 'America/New_York';
function nyParts(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return p;   // { year, month, day, hour, minute }
}

/* ---------- R2 (S3-compatible), signed by hand (AWS Signature Version 4) ---------- */
const sha = (data, enc = 'hex') => crypto.createHash('sha256').update(data).digest(enc);
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
async function r2Put(key, body, contentType) {
  const acct = process.env.R2_BACKUP_ACCOUNT_ID, id = process.env.R2_BACKUP_ACCESS_KEY_ID, secret = process.env.R2_BACKUP_SECRET_ACCESS_KEY, bucket = process.env.R2_BACKUP_BUCKET;
  if (!acct || !id || !secret || !bucket) throw new Error('The backup bucket isn’t connected yet. Add its keys in Vercel.');
  const host = `${acct}.r2.cloudflarestorage.com`;
  const path = '/' + [bucket, ...key.split('/')].map(encodeURIComponent).join('/');
  const now = new Date(), amzDate = now.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = amzDate.slice(0, 8);
  const payload = sha(body);
  const headers = { host, 'x-amz-content-sha256': payload, 'x-amz-date': amzDate };
  const signed = Object.keys(headers).sort();
  const canonical = ['PUT', path, '', ...signed.map(h => `${h}:${headers[h]}`), '', signed.join(';'), payload].join('\n');
  const scope = `${day}/auto/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha(canonical)].join('\n');
  const kSign = hmac(hmac(hmac(hmac('AWS4' + secret, day), 'auto'), 's3'), 'aws4_request');
  const sig = crypto.createHmac('sha256', kSign).update(toSign).digest('hex');
  const r = await fetch(`https://${host}${path}`, { method: 'PUT', body, headers: {
    'x-amz-content-sha256': payload, 'x-amz-date': amzDate, 'Content-Type': contentType,
    Authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${signed.join(';')}, Signature=${sig}` } });
  if (!r.ok) throw new Error(`The backup bucket answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed.' });
  const cron = String(req.headers['x-ftc-cron'] || '') || null;
  let who = null;
  if (!cron) { who = await person(req); if (!who) return send(res, 401, { error: 'Please sign in again.' }); if (who.role !== 'admin') return send(res, 403, { error: 'Only an admin can start a backup.' }); }
  const body = await readJson(req);
  const t = nyParts();
  if (cron && t.hour !== '00' && !body.now) return send(res, 200, { ok: true, skipped: 'Not midnight in New York.' });   // ({now: true} runs it anyway)

  const token = who ? who.token : null, s = cron;
  const st = { at: new Date().toISOString(), by: who ? (who.name || who.email) : 'Nightly backup' };
  try {
    const dump = await rpc('ftc_backup_dump', { s }, token);
    const json = Buffer.from(JSON.stringify(dump));
    const gz = zlib.gzipSync(json, { level: 9 });
    const key = `ft-comms/${t.year}/${t.year}-${t.month}-${t.day}_${t.hour}${t.minute}.json.gz`;
    await r2Put(key, gz, 'application/gzip');
    Object.assign(st, { ok: true, key, bytes: gz.length, rows: Object.fromEntries(Object.entries(dump.tables || {}).map(([k, v]) => [k, (v || []).length])) });
  } catch (e) { Object.assign(st, { ok: false, error: e.message || String(e) }); }
  try { await rpc('ftc_backup_done', { st, s }, token); } catch (e) {}
  return send(res, st.ok ? 200 : 500, st);
};
