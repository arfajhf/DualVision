const PERIODS = new Set(['today', 'yesterday', '7_days_ago']);
const MAX_RESPONSE = 1024 * 1024;
const REPORT_PATH = '/admin_api/v1/report/build';
const providerError = (status, message) => Object.assign(new Error(message), {status});

export function createKeitaroProvider({env = process.env, fetchImpl = globalThis.fetch} = {}) {
  const rawUrl = (env.KEITARO_BASE_URL || '').trim();
  const apiKey = (env.KEITARO_API_KEY || '').trim();
  const timezone = (env.KEITARO_TIMEZONE || 'Asia/Jakarta').trim();
  let base, configurationError;
  if (!rawUrl || !apiKey) configurationError = 'Set KEITARO_BASE_URL and KEITARO_API_KEY in .env.';
  else {
    try {
      base = new URL(rawUrl);
      if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw Error();
      new Intl.DateTimeFormat('en', {timeZone: timezone});
      if (/[\r\n]/.test(apiKey)) throw Error();
    } catch { configurationError = 'Use a valid HTTPS tracker origin, API key and IANA timezone.'; }
  }
  const cache = new Map();
  let busy = false;
  let lastSuccess = null;
  const status = () => ({configured: !configurationError, host: !configurationError ? base.host : null, timezone, lastSuccess, message: configurationError || 'Ready to test.'});

  async function report(period = 'today', {force = false} = {}) {
    if (configurationError) throw providerError(503, configurationError);
    if (!PERIODS.has(period)) throw providerError(400, 'Unsupported report period.');
    const cached = cache.get(period);
    if (!force && cached && Date.now() - Date.parse(cached.updatedAt) < 30000) return {...cached, cached: true};
    if (busy) throw providerError(429, 'A Keitaro request is in progress. Try again later.');
    busy = true;
    try {
      let response;
      try {
        response = await fetchImpl(new URL(REPORT_PATH, base), {
          method: 'POST', redirect: 'error',
          headers: {'Api-Key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json'},
          body: JSON.stringify({range: {interval: period, timezone}, dimensions: ['day'], measures: ['clicks', 'bots']}),
          signal: AbortSignal.timeout(8000)
        });
      } catch { throw providerError(502, 'Could not reach Keitaro over HTTPS. Check the URL, TLS and network.'); }
      if ([401,403].includes(response.status)) throw providerError(502, 'Keitaro refused the API key or report permission.');
      if (response.status === 402) throw providerError(502, 'Keitaro reports that Admin API is unavailable for this edition.');
      if (!response.ok) throw providerError(502, 'Keitaro rejected the report request (HTTP '+response.status+'). Check API version and permissions.');
      let payload;
      try {
        if (!response.body) throw Error();
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let size = 0, text = '';
        while (true) {
          const {done,value} = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_RESPONSE) { await reader.cancel(); throw Error(); }
          text += decoder.decode(value, {stream:true});
        }
        payload = JSON.parse(text + decoder.decode());
      } catch { throw providerError(502, 'Keitaro returned an unreadable or oversized report.'); }
      if (!Array.isArray(payload?.rows)) throw providerError(502, 'Unexpected Keitaro report format.');
      let clicks = 0, bots = 0;
      for (const row of payload.rows) {
        // Treat unknown fields as errors rather than reporting misleading zero counts.
        const num = v => ((typeof v === 'number') || (typeof v === 'string' && /^\d+$/.test(v))) ? Number(v) : NaN;
        const c = num(row?.clicks), b = num(row?.bots);
        if (!Number.isSafeInteger(c) || !Number.isSafeInteger(b) || c < 0 || b < 0 || b > c) throw providerError(502, 'Unexpected bot/click metrics in Keitaro report.');
        clicks += c; bots += b;
      }
      if (!Number.isSafeInteger(clicks) || !Number.isSafeInteger(bots)) throw providerError(502, 'Keitaro report counts exceed supported limits.');
      lastSuccess = new Date().toISOString();
      const result = {period, timezone, clicks, bots, unflagged: clicks-bots, botShare: clicks ? bots/clicks*100 : 0, updatedAt: lastSuccess, cached:false};
      cache.set(period, result);
      return result;
    } finally {busy = false;}
  }
  return {status, report};
}
