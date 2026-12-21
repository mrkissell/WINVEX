export async function transfer(job,token){
  const {uid,amount,id}=job
  if(!Number.isSafeInteger(uid)||uid<1||!Number.isSafeInteger(amount)||amount<1||!id)throw Error('Invalid job')
  const res=await fetch('https://foxcoin-185-200-243-220.sslip.io/api/service/transfer',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','User-Agent':'WINVEX/1.0 (+https://winvex.pages.dev)',Accept:'application/json'},
    body:JSON.stringify({user_id:uid,sum:amount,idempotency_key:'winvex-'+id}),
    redirect:'manual',signal:AbortSignal.timeout(15000)})
  if(!res.ok){
    const error=Error('FoxCoin HTTP '+res.status)
    error.http=res.status
    throw error
  }
  const {status,data}=await res.json()
  if(status!=='ok'||data?.user_id!==uid||data.sum!==amount||typeof data.unique_id!=='string'||!data.unique_id.trim())
    throw Error('Unconfirmed payment')
  return data.unique_id
}
