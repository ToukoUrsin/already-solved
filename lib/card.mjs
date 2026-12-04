// What an agent can know about an issue at the moment it is filed: title + the start of the report.
export function clean(body = '') {
  return String(body || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/^#+\s*(Description|Issue Type|Warning: Please confirm.*|Jira Link.*)$/gim, ' ')
    .replace(/- \[[ x]\] I confirm this issue does not contain any sensitive information\.?/gi, ' ')
    .replace(/Jira Link: \S+/gi, ' ')
    .replace(/\[DB-\d+\]:?\s*/g, ' ')
    .replace(/https?:\/\/\S{60,}/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
export function card(title, body, n) {
  const head = n ? '#' + n + ' ' : '';
  return (head + title + ' — ' + clean(body).slice(0, 700)).trim();
}
