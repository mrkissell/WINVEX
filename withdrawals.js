import {changeBalance} from './amounts.js'
const unit=1000000
export function reserve(s,c){
  if(c.version!==s.version)return 'Баланс изменился. Обновите кошелёк.'
  if(c.action==='cancelWithdrawal'){
    if(!s.pending||s.pending.id!==c.id||s.pending.status!=='queued')return 'Отмена уже невозможна.'
    finish(s,'cancelled')
    return
  }
  if(s.pending)return 'Уже есть заявка на вывод.'
  if(s.game)return 'Сначала завершите игру.'
  const cost=c.amount*unit
  if(!Number.isSafeInteger(c.amount)||c.amount<1||!Number.isSafeInteger(cost)||BigInt(cost)>BigInt(s.score))
    return 'Введите целую сумму от 1 FC в пределах баланса.'
  changeBalance(s,-cost)
  s.pending={auto:c.auto===true,id:crypto.randomUUID(),amount:c.amount,status:'queued',at:Date.now()}
  s.version++
}
function finish(s,status,tx){
  const p=s.pending
  if(p.source!=='treasury'&&['cancelled','empty','rejected'].includes(status))changeBalance(s,p.amount*unit)
  const list=[{...p,status,tx,finished:Date.now()},...(s.withdrawals||[])]
  for(const w of list.slice(30))if(w.status==='paid'){
    const archive=s.paidArchive??=[]
    archive.push([w.finished,w.amount])
    s.paidArchive=archive.filter(([t])=>t>=Date.now()-31*86400000)
  }
  s.withdrawals=list.slice(0,30)
  delete s.pending
  s.version++
}
export async function queueTreasuryWithdrawal(db,uid,c){
  const {isAdmin}=await import('./admins.js')
  if(!isAdmin(uid))return {error:'Только для администраторов.'}
  if(!Number.isSafeInteger(c.amount)||c.amount<1||!Number.isSafeInteger(c.amount*unit))
    return {error:'Введите целое число FC от 1.'}
  if(!await autoOnline(db))return {error:'Сервис выплат временно недоступен.'}
  const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(uid).first()
  if(!row)return {error:'Кошелёк не найден.'}
  const s=JSON.parse(row.data)
  if(s.pending)return {error:'Открыта заявка на '+s.pending.amount+' FC · '+(s.pending.status==='queued'?'ожидает отправки':'проверяется перевод')+' · '+s.pending.id}
  if(s.version!==c.version)return {error:'Баланс обновился. Обновите кошелёк и повторите.'}
  s.pending={id:crypto.randomUUID(),source:'treasury',auto:true,status:'queued',at:Date.now(),amount:c.amount}
  s.version++
  const result=await db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?').bind(JSON.stringify(s),uid,row.data).run()
  return result.meta.changes?{treasuryQueued:true,version:s.version,pending:s.pending}:{error:'Кошелёк изменился. Обновите данные.'}
}
export async function autoOnline(db){
  try{
    const row=await db.prepare('SELECT stamp FROM winvex_payout_worker WHERE id=1').first()
    return !!row&&Math.abs(Date.now()-row.stamp)<45000
  }catch(e){
    if(String(e).includes('no such table'))return false
    throw e
  }
}
export async function processJob(db,c){
  if(c.op==='autoList'){
    await db.prepare('CREATE TABLE IF NOT EXISTS winvex_payout_worker(id INTEGER PRIMARY KEY,stamp INTEGER)').run()
    await db.prepare('INSERT OR REPLACE INTO winvex_payout_worker VALUES(1,?)').bind(c.at).run()
    const rows=await db.prepare(`SELECT uid,json_extract(data,'$.pending') AS job FROM winvex_v2
      WHERE json_extract(data,'$.pending.auto')=1
      AND (json_extract(data,'$.pending.status')='queued' OR
        (json_extract(data,'$.pending.status')='processing' AND json_extract(data,'$.pending.retryAt')<=?
         AND json_extract(data,'$.pending.attempts')<3 AND json_extract(data,'$.pending.at')>?))
      ORDER BY json_extract(data,'$.pending.at') LIMIT 10`).bind(Date.now(),Date.now()-600000).all()
    return {jobs:rows.results.map(r=>({uid:r.uid,...JSON.parse(r.job)}))}
  }
  if(c.op==='list'){
    const rows=await db.prepare("SELECT uid,json_extract(data,'$.pending') AS job FROM winvex_v2 WHERE json_extract(data,'$.pending.id') IS NOT NULL AND coalesce(json_extract(data,'$.pending.auto'),0)=0 ORDER BY json_extract(data,'$.pending.at') LIMIT 100").all()
    return {jobs:rows.results.map(r=>({uid:r.uid,...JSON.parse(r.job)}))}
  }
  for(let n=0;n<5;n++){
    const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(c.uid).first()
    if(!row)return {ok:false}
    const s=JSON.parse(row.data), p=s.pending
    if(!p||p.id!==c.id||p.amount!==c.amount)return {ok:false}
    if(!!p.auto!==(c.auto===true))return {ok:false}
    if(c.op==='autoClaim'&&p.auto){
      const now=Date.now()
      if(p.status==='queued'){
        if(now-p.at>120000)return {ok:false}
      }else if(p.status!=='processing'||!(p.retryAt<=now)||!(p.attempts<3)||now-p.at>=600000)return {ok:false}
      p.status='processing'
      p.attempts=(p.attempts||0)+1
      p.retryAt=now+45000
      s.version++
    }else if(c.op==='autoReject'&&p.auto&&
      (p.status==='queued'||(p.status==='processing'&&p.attempts===1&&c.first===true))){
      finish(s,c.empty===true?'empty':'rejected')
    }else if(c.op==='claim'&&!p.auto&&p.status==='queued'){
      p.status='processing'
      s.version++
    }else if(c.op==='paid'&&p.status==='processing'&&typeof c.tx==='string'&&c.tx.trim()){
      s.lastPaid=Date.now()
      finish(s,'paid',c.tx)
    }else if(c.op==='decline'&&p.status==='queued'){
      finish(s,'cancelled')
    }else return {ok:false}
    const write=await db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?').bind(JSON.stringify(s),c.uid,row.data).run()
    if(write.meta.changes)return {ok:true,attempt:p.attempts}
  }
  return {ok:false}
}
