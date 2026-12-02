import fs from 'node:fs';
const env = Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url),'utf8').split('\n').map(l=>l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"?([^"\n]*)"?\s*$/)).filter(Boolean).map(m=>[m[1],m[2]]));
const key = env.NEBIUS_API_KEY; const base='https://api.tokenfactory.nebius.com/v1';
const models = process.argv.slice(2);
const list = await fetch(base+'/models',{headers:{Authorization:'Bearer '+key}}).then(r=>r.json()).catch(e=>({err:String(e)}));
console.log('MODELS', JSON.stringify((list.data||[]).map(m=>m.id)).slice(0,3000) || JSON.stringify(list).slice(0,500));
for (const model of models) { const t=Date.now();
  const r = await fetch(base+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model,messages:[{role:'system',content:'Return only JSON.'},{role:'user',content:'Classify the support ticket into one of [billing, bug, feature_request, account]. Ticket: "I was charged twice this month". Return {"label": "..."}'}],max_tokens:300,temperature:0})});
  const txt = await r.text(); let j; try{ j=JSON.parse(txt);}catch{ j={raw:txt.slice(0,300)} }
  console.log(model, r.status, (Date.now()-t)+'ms', JSON.stringify({content:j.choices?.[0]?.message?.content?.slice(0,200), reasoning: !!j.choices?.[0]?.message?.reasoning_content, usage:j.usage, err:j.error||j.detail||j.raw}).slice(0,500));
}