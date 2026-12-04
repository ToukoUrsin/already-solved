import { call } from '../lib/meko.mjs';
const [name, args] = process.argv.slice(2);
const r = await call(name, JSON.parse(args));
console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 1));
