import { call } from '../lib/meko.mjs';
const URL_='https://mcp.mekodata.ai/mcp';

const H={'content-type':'application/json',accept:'application/json, text/event-stream',authorization:'Bearer '+process.env.MEKO_API_KEY};
let r=await fetch(URL_,{method:'POST',headers:H,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'x',version:'1'}}})});
const sid=r.headers.get('mcp-session-id'); H['mcp-session-id']=sid;
await fetch(URL_,{method:'POST',headers:H,body:JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized',params:{}})});
r=await fetch(URL_,{method:'POST',headers:H,body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list',params:{}})});
const t=await r.text(); const line=t.trim().startsWith('{')?t:t.split('\n').filter(l=>l.startsWith('data:')).pop().slice(5);
const j=JSON.parse(line); console.log(JSON.stringify(j.result.tools.map(x=>({name:x.name,props:Object.keys(x.inputSchema?.properties||{})}))));