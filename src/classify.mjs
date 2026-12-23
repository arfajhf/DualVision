export function classify(value = '') {
  const ua = String(value).slice(0, 512).trim();
  if (!ua) return {class: 'unknown', reason: 'Missing User-Agent', ua};
  if (/\b(bot|crawler|spider|headless|curl|wget|python-requests)\b/i.test(ua)) return {class: 'automated', reason: 'Automation token in User-Agent', ua};
  if (/\b(Chrome|Chromium|Firefox|Safari|Edg)\//i.test(ua) && /Mozilla\//i.test(ua)) return {class: 'browser', reason: 'Browser-shaped User-Agent', ua};
  return {class: 'unknown', reason: 'No recognized marker', ua};
}
