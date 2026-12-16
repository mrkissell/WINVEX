import {reserve} from '../withdrawals.js'
import {applyReceipt} from '../receipts.js'
const OWNER=8716738710, SERVICE='64a9c1b9030d', UNIT=1000000
const bytes=s=>new TextEncoder().encode(s)
async function key(secret,usage){
  return crypto.subtle.importKey('raw',secret,{name:'HMAC',hash:'SHA-256'},false,[usage])
}
export async function identify(auth,token){
  const p=new URLSearchParams(auth), hash=p.get('hash')
  if(!token||!hash||!/^[0-9a-f]{64}$/.test(hash)||new Set(p.keys()).size!==p.size)return
  p.delete('hash')
  p.sort()
  const secret=await crypto.subtle.sign('HMAC',await key(bytes('WebAppData'),'sign'),bytes(token))
  const valid=await crypto.subtle.verify('HMAC',await key(secret,'verify'),
    Uint8Array.from(hash.match(/../g),x=>parseInt(x,16)),bytes([...p].map(([k,v])=>k+'='+v).join('\n')))
  const age=Date.now()/1000-Number(p.get('auth_date'))
  if(valid&&age>=-30&&age<=3600)return JSON.parse(p.get('user')).id
}
function random(n){
  let v
  do{v=crypto.getRandomValues(new Uint32Array(1))[0]}while(v>=Math.floor(2**32/n)*n)
  return v%n
}
export function play(s,c,now){
  const valid=s.version===c.version, a=c.action
  if(!s.game&&valid&&['crash','mines'].includes(a)&&s.score>=10*UNIT){
    s.score-=10*UNIT
    s.result=''
    s.version++
    const g=s.game={kind:a,start:now,opened:[]}
    if(a==='crash')g.limit=Math.max(100,Math.min(1000,Math.floor(97000000/(1+random(1000000)))))
    else{
      g.bombs=[]
      while(g.bombs.length<3){
        const i=random(16)
        if(!g.bombs.includes(i))g.bombs.push(i)
      }
    }
  }
  const g=s.game
  if(!g)return null
  const flying=g.kind==='crash', i=c.cell
  let lost=false
  if(!flying&&valid&&a==='open'&&Number.isInteger(i)&&i>=0&&i<16&&!g.opened.includes(i)){
    lost=g.bombs.includes(i)
    if(!lost){g.opened.push(i);s.version++}
  }
  const n=g.opened.length
  const x=flying?100+Math.floor(Math.max(0,now-g.start)/100):
    n?Math.floor(97*16*15*14/((16-n)*(15-n)*(14-n))):100
  if(flying)lost=x>=g.limit
  if(lost)s.result=(flying?'Краш на '+(g.limit/100).toFixed(2)+'×':'Мина')+' · −10 FC'
  else if(n===13||(valid&&a==='cash'&&(flying||n))){
    s.score+=x*(UNIT/10)
    s.result='Забрали '+x/10+' FC при '+(x/100).toFixed(2)+'×'
  }else return {kind:g.kind,x,opened:g.opened}
  s.game=null
  s.version++
  return null
}
async function sync(uid,s,token){
  let offset=0

  for(let page=0;page<40;page++){
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(),7000)
    let body
    try{
      const res=await fetch('https://foxcoin-185-200-243-220.sslip.io/api/service/history?limit=100&offset='+offset,
        {headers:{Authorization:'Bearer '+token},redirect:'error',signal:controller.signal})
      if(!res.ok)throw Error([401,403].includes(res.status)?'auth':res.status===429?'limit':'network')
      body=await res.json()
    }catch(e){
      if(['auth','limit'].includes(e.message))throw e
      throw Error(e instanceof SyntaxError?'format':'network')
    }finally{clearTimeout(timer)}
    if(body.status!=='ok'||!Array.isArray(body.data))throw Error()
    for(const r of body.data)await applyReceipt(s,uid,r)
    if(body.next_offset==null)return
    if(!Number.isInteger(body.next_offset)||body.next_offset<=offset)throw Error()
    offset=body.next_offset
  }
  throw Error()
}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
export async function onRequestPost({request,env}){
  try{
    const db=env.DB||env.WINVEX_DB, token=env.FOXCOIN_KEY?.trim()||env.FOXCOIN_ACCESS_KEY?.trim()
    if(!db||request.headers.get('content-type')!=='application/json')return reply({},400)
    const raw=await request.text()
    if(raw.length>16384)return reply({},400)
    const c=JSON.parse(raw), uid=await identify(c.auth,env.BOT_TOKEN||env.TELEGRAM_BOT_TOKEN)
    if(!Number.isSafeInteger(uid)||(c.action==='admin'&&uid!==OWNER))return reply({},403)
    const q=(sql,...args)=>db.prepare(sql).bind(...args)
    let row
    try{row=await q('SELECT data FROM winvex_v2 WHERE uid=?',uid).first()}
    catch(e){
      if(!String(e).includes('no such table'))throw e
      await db.prepare('CREATE TABLE IF NOT EXISTS winvex_v2(uid INTEGER PRIMARY KEY,data TEXT NOT NULL)').run()
    }
    if(!row){
      const init={joined:Math.floor(Date.now()/1000)*1000,version:0,score:0,total:0,receipts:[],game:null,result:'',checked:0,ok:false}
      await q('INSERT OR IGNORE INTO winvex_v2 VALUES(?,?)',uid,JSON.stringify(init)).run()
    }
    let relay=false
    try{
      const heartbeat=await db.prepare('SELECT stamp FROM winvex_sync WHERE id=1').first()
      relay=!!heartbeat&&Math.abs(Date.now()-heartbeat.stamp)<65000
    }catch(e){if(!String(e).includes('no such table'))throw e}
    for(let retry=0;retry<4;retry++){
      if(!row)row=await q('SELECT data FROM winvex_v2 WHERE uid=?',uid).first()
      let s=JSON.parse(row.data)
      if(['withdraw','cancelWithdrawal'].includes(c.action)){
        const error=reserve(s,c)
        if(error)return reply({error})
      }
      const game=play(s,c,Date.now())
      const manual=c.action==='sync'
      const interval=s.issue==='limit'?60000:manual?5000:s.ok?15000:60000
      if(!relay&&token&&(manual||c.action==='view')&&!game&&Date.now()-s.checked>=interval){
        const copy=structuredClone(s)
        try{await sync(uid,copy,token);s=copy;s.ok=true;s.issue=null}
        catch(e){s.ok=false;s.issue=['auth','limit','network'].includes(e.message)?e.message:'format'}
        s.checked=Date.now()
      }
      const data=JSON.stringify(s)
      if(data!==row.data){
        const write=await q('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?',data,uid,row.data).run()
        if(!write.meta.changes){row=null;continue}
      }
      let stats
      if(c.action==='admin'){
        const r=await db.prepare("SELECT count(*) n,count(json_extract(data,'$.game')) active,sum(json_array_length(data,'$.receipts')) payments,sum(json_extract(data,'$.total')) total FROM winvex_v2").first()
        stats=[r.n,r.active,r.payments,r.total/UNIT]
      }
      return reply({pending:s.pending,withdrawals:(s.withdrawals||[]).slice(0,5),canWithdraw:true,uid,admin:uid===OWNER,stats,version:s.version,game,result:s.result,score:String(s.score/UNIT),
        total:String(s.total/UNIT),payments:s.receipts.sort((a,b)=>b[1]-a[1]).slice(0,10).map(r=>r.slice(0,2)),
        syncIssue:uid===OWNER?(token?s.issue:'config'):null,relay,enabled:relay||Boolean(token&&s.ok),demo:false})
    }
    return reply({},409)
  }catch{return reply({},400)}
}
