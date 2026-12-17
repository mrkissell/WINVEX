import {fundReserve} from '../funding.js'
import {capacity,mineOffer} from '../risk.js'
import {writeTreasury} from '../treasury.js'
import {processJob} from '../withdrawals.js'
import {applyReceipt} from '../receipts.js'
const pub={kty:'EC',crv:'P-256',x:'8sKf18c7-P2fUMZ06miI4RAV62QKFRVT2qICUvbL7J8',y:'VCsp2dgm4GnTJn2bj8149OF31UilwpmIOGe1mTvy3fs'}
export async function onRequestPost({request,env}){
  const reject=()=>new Response(null,{status:403})
  const db=env.DB||env.WINVEX_DB
  if(!db||!request.headers.has('X-Receipt-Signature'))return reject()
  try{
    const raw=await request.text()
    if(raw.length>500000)return reject()
    const sig=Uint8Array.from(atob(request.headers.get('X-Receipt-Signature')),c=>c.charCodeAt(0))
    const key=await crypto.subtle.importKey('jwk',pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
    if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,sig,new TextEncoder().encode(raw)))return reject()
    const payload=JSON.parse(raw)
    const {at,records}=payload
    if(!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>90000)return reject()
    if(payload.purpose==='allocateConfirmedDeposit'&&typeof payload.id==='string'&&payload.id){
      const funding=await fundReserve(db,8716738710,430000000,null,{id:payload.id,time:Date.parse('2026-12-17T10:10:26Z')/1000})
      const bank=await capacity(db)
      const {balance,held,wallets,pending,exposure,free,reason,config}=bank
      return Response.json({funding,balance,held,wallets,pending,exposure,free,reason,reserve:config.reserve,
        sample:mineOffer(bank,56250000,3,88)},{headers:{'Cache-Control':'no-store'}})
    }
    if(payload.purpose==='treasury')return Response.json({saved:await writeTreasury(db,payload)})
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
    await db.prepare('INSERT OR REPLACE INTO winvex_sync VALUES(1,?)').bind(at).run()
    return Response.json({credited,registered})
  }catch{return new Response(null,{status:400})}
}
