import { call, DATAPACK } from '../lib/meko.mjs';
const [name, args] = process.argv.slice(2);
const a = JSON.parse(args || '{}'); if (!a.datapack_id && process.env.NODP !== '1') a.datapack_id = DATAPACK;
console.log(JSON.stringify(await call(name, a), null, 1));
