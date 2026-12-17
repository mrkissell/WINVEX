export function normalizeName(raw){
  return String(raw||'').trim().replace(/^(?:https?:\/\/)?(?:www\.)?t\.me\//i,'').replace(/^@/,'').split(/[/?#]/)[0].trim().toLowerCase().slice(0,64)
}

// A signed operator lookup can confirm an exact name, never register a player or return a wallet.
export async function checkPlayer(db,token,request){
  const name=normalizeName(request.username)
  if(!/^[a-z0-9_]{1,32}$/.test(name)||!Number.isSafeInteger(request.offset)||request.offset<0)return {error:'invalid'}
  const found=await db.prepare("SELECT 1 AS ok FROM winvex_v2 WHERE lower(json_extract(data,'$.username'))=? LIMIT 1").bind(name).first()
  if(found)return {found:true,source:'stored'}
  const {results}=await db.prepare("SELECT uid,json_extract(data,'$.username') username FROM winvex_v2 ORDER BY uid LIMIT 11 OFFSET ?").bind(request.offset).all()
  let unknown=0
  for(const row of results.slice(0,10)){
    try{
      const response=await fetch('https://api.telegram.org/bot'+token+'/getChat',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:row.uid}),
        redirect:'error',signal:AbortSignal.timeout(4000)})
      const {ok,result}=await response.json()
      if(!ok||result?.type!=='private'||result.id!==row.uid){unknown++;continue}
      if(result.username?.toLowerCase()!==name)continue
      const write=await db.prepare("UPDATE winvex_v2 SET data=json_set(data,'$.username',?) WHERE uid=? AND coalesce(json_extract(data,'$.username'),'')=?").bind(result.username,row.uid,row.username||'').run()
      if(write.meta.changes)return {found:true,source:'telegram'}
      unknown++
    }catch{unknown++}
  }
  return {found:false,unknown,next:results.length>10?request.offset+10:null}
}
