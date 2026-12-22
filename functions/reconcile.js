import {awards} from '../league.js'
import {closeExpired} from '../flights.js'
import {writeTreasury} from '../treasury.js'
import {processJob} from '../withdrawals.js'
import payoutPublic from '../payout-public.js'
import {applyReceipt} from '../receipts.js'
const pub={kty:'EC',crv:'P-256',x:'8sKf18c7-P2fUMZ06miI4RAV62QKFRVT2qICUvbL7J8',y:'VCsp2dgm4GnTJn2bj8149OF31UilwpmIOGe1mTvy3fs'}
const cloudPublic={"kty":"EC","x":"405oi2lo-NtWJwItYtmVOvhk6odnKEqz4CpWlVm3F4A","y":"BKlLk9ew773qkaZWUjkuSVa95CRVKNCGvwQKQp54DE0","crv":"P-256"}
export async function onRequestPost({request,env,waitUntil}){
  const reject=()=>new Response(null,{status:403})
  const db=env.DB||env.WINVEX_DB
  if(!db||!request.headers.has('X-Receipt-Signature'))return reject()
  try{
    const raw=await request.text()
    if(raw.length>500000)return reject()
    const sig=Uint8Array.from(atob(request.headers.get('X-Receipt-Signature')),c=>c.charCodeAt(0))
    const cloud=request.headers.get('X-Winvex-Sync')==='actions'
    const payout=request.headers.get('X-Winvex-Sync')==='payout'
    const key=await crypto.subtle.importKey('jwk',payout?payoutPublic:cloud?cloudPublic:pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
    if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,sig,new TextEncoder().encode(raw)))return reject()
    const payload=JSON.parse(raw)
    const {at,records}=payload
    if(!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>90000)return reject()
    if(payout){
      if(payload.purpose!=='withdrawal'||payload.auto!==true||!['autoList','autoClaim','autoReject','paid'].includes(payload.op))return reject()
      const result=await processJob(db,payload)
      if(result.jobs)result.jobs=result.jobs.slice(0,3)
      return Response.json(result,{headers:{'Cache-Control':'no-store'}})
    }
    if(!cloud&&payload.purpose==='gift500-20261222'){
      const gift=JSON.stringify({period:'gift',at,amount:500000000,left:500000000,campaign:'gift500-20261222'})
      await db.prepare('CREATE TABLE IF NOT EXISTS gift500_20261222(uid INTEGER PRIMARY KEY,issued INTEGER,queued INTEGER)').run()
      const check=db.prepare(`SELECT count(*) users,
        count(CASE WHEN coalesce(json_type(data,'$.prizes'),'array')!='array' THEN 1 END) invalid,
        count(CASE WHEN json_array_length(data,'$.prizes')>0 THEN 1 END) active FROM winvex_v2`)
      const audit=db.prepare(`SELECT count(*) recipients,sum(queued) queued,
        count(CASE WHEN (SELECT count(*) FROM json_each(u.data,'$.prizes') j WHERE json_extract(j.value,'$.campaign')='gift500-20261222' AND json_extract(j.value,'$.amount')=500000000)
        +(SELECT count(*) FROM json_each(u.data,'$.bonusHistory') h WHERE json_extract(h.value,'$.campaign')='gift500-20261222' AND json_extract(h.value,'$.amount')=500000000)=1 THEN 1 END) verified
        FROM gift500_20261222 g LEFT JOIN winvex_v2 u ON g.uid=u.uid`)
      if(payload.issue!==true)return Response.json({...await check.first(),...await audit.first()})
      const guard="NOT EXISTS(SELECT 1 FROM gift500_20261222) AND NOT EXISTS(SELECT 1 FROM winvex_v2 WHERE coalesce(json_type(data,'$.prizes'),'array')!='array')"
      const result=await db.batch([
        db.prepare(`UPDATE winvex_v2 SET data=json_insert(json_insert(data,'$.prizes',json('[]')),'$.prizes[#]',json(?)) WHERE ${guard}`).bind(gift),
        db.prepare(`INSERT INTO gift500_20261222 SELECT uid,?,json_array_length(data,'$.prizes')>1 FROM winvex_v2 WHERE ${guard}`).bind(at),
        audit
      ])
      return Response.json({changed:result[0].meta.changes,...result[2].results[0]})
    }
    if(!cloud&&payload.purpose==='workerStatus'){
      const row=await db.prepare('SELECT stamp FROM winvex_sync WHERE id=3').first()
      const cash=await db.prepare('SELECT stamp FROM winvex_treasury WHERE id=1').first()
      const report=await db.prepare("SELECT name FROM sqlite_master WHERE name='worker_report'").first()
      const beat=await db.prepare('SELECT stamp FROM winvex_payout_worker WHERE id=1').first()
      const pending=await db.prepare("SELECT count(*) n FROM winvex_v2 WHERE json_extract(data,'$.pending.auto')=1").first()
      const markers=await db.prepare("SELECT name FROM sqlite_master WHERE name='league_done'").first()
      const league=markers?(await db.prepare('SELECT period,until FROM league_done').all()).results:[]
      return Response.json({league,payoutAt:beat?.stamp,pending:pending.n,stamp:row?.stamp??null,cash:cash?.stamp,report:report?await db.prepare('SELECT * FROM worker_report WHERE id=1').first():null},{headers:{'Cache-Control':'no-store'}})
    }
    if(cloud&&payload.purpose==='workerReport'){
      await awards(db,Date.now())
      if(![payload.cash,payload.history].every(x=>typeof x==='string'&&/^[a-zA-Z0-9 ]{1,40}$/.test(x)))return reject()
      await db.prepare('CREATE TABLE IF NOT EXISTS worker_report(id INTEGER PRIMARY KEY,stamp INTEGER,cash TEXT,history TEXT)').run()
      await db.prepare('INSERT OR REPLACE INTO worker_report VALUES(1,?,?,?)').bind(at,payload.cash,payload.history).run()
      return Response.json({ok:true})
    }
    if(cloud&&payload.purpose!=='treasury'&&payload.purpose!=='deposits')return reject()
    if(payload.purpose==='treasury'){
      const saved=await writeTreasury(db,payload)
      if(saved&&waitUntil)waitUntil(closeExpired(db))
      return Response.json({saved})
    }
    if(payload.purpose==='withdrawal')return Response.json(await processJob(db,payload))
    if(!Array.isArray(records))return reject()
    let credited=0, registered=0
    for(const uid of new Set(records.map(r=>r.user_id))){
      for(let tries=0;tries<5;tries++){
        const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(uid).first()
        if(!row)break
        const s=JSON.parse(row.data), before=s.receipts.length
        for(const r of records)await applyReceipt(s,uid,r)
        const added=s.receipts.length-before
        if(!added){registered++;break}
        const write=await db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?').bind(JSON.stringify(s),uid,row.data).run()
        if(write.meta.changes){credited+=added;registered++;break}
        if(tries===4)throw Error()
      }
    }
    await db.prepare('CREATE TABLE IF NOT EXISTS winvex_sync(id INTEGER PRIMARY KEY,stamp INTEGER)').run()
    if(!cloud||payload.complete===true){
      await db.prepare('INSERT INTO winvex_sync(id,stamp) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET stamp=excluded.stamp WHERE excluded.stamp>winvex_sync.stamp').bind(cloud?(payload.source==='worker'?3:2):1,at).run()
    }
    return Response.json({credited,registered})
  }catch{return new Response(null,{status:400})}
}
