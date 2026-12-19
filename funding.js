import {changeBalance} from './amounts.js'
import {OWNER,isAdmin} from './admins.js'
// Reclassify the acting administrator's personal funds. The FoxCoin receipt stays credited
// so reconciliation cannot add the same transfer a second time.
export async function fundReserve(db,uid,amount,version,receipt){
  if(!isAdmin(uid)||(receipt&&uid!==OWNER)||!Number.isSafeInteger(amount)||amount<=0)return {error:'Недопустимая операция.'}
  const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(uid).first()
  if(!row)return {error:'Кошелёк администратора не найден.'}
  const s=JSON.parse(row.data)
  const funds=s.funding??=[]
  if(receipt){
    if(funds.some(f=>f.receipt===receipt.id))return {already:true,score:s.score}
    if(!s.receipts.some(([sum,time,id])=>id===receipt.id&&time===receipt.time&&Number(sum)*1e6===amount))
      return {error:'Зачисление не найдено.'}
  }else if(!Number.isSafeInteger(version)||s.version!==version){
    return {error:'Баланс изменился. Проверьте сумму ещё раз.'}
  }
  if(BigInt(s.score)<BigInt(amount))return {error:'Недостаточно личных FC.',score:s.score}
  changeBalance(s,-amount)
  s.version++
  funds.push({amount,at:Date.now(),receipt:receipt?.id})
  const result=await db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?').bind(JSON.stringify(s),uid,row.data).run()
  return result.meta.changes?{ok:true,score:s.score,version:s.version}:{error:'Баланс изменился. Обновите данные.'}
}
