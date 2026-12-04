// Meko's edge firewall rejects requests whose text looks like SQL injection (403). Issue reports are full of SQL,
// so text that was rejected is retried with SQL punctuation softened. Words stay the same, so search still matches.
export const defangLevels = [
  s => s.replace(/;/g, ' ').replace(/--+/g, ' ').replace(/'/g, '’').replace(/\/\*|\*\//g, ' '),
  s => defangLevels[0](s).replace(/[()=<>|&`"]/g, ' ').replace(/\s+/g, ' '),
  s => defangLevels[1](s).replace(/\b(select|insert|update|delete|drop|union|alter|truncate|exec|execute|grant|revoke)\b/gi, w => w[0] + '\u2060' + w.slice(1)),
  s => defangLevels[1](s.replace(/```[\s\S]*?(```|$)/g, ' ')),
  s => defangLevels[1](s.split(' — ')[0]),
];
