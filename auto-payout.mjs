import {transfer} from './transfer.mjs'

export async function available(token){
  const res=await fetch('https://foxcoin-185-200-243-220.sslip.io/api/service/info',{
    headers:{Authorization:'Bearer '+token,'User-Agent':'WINVEX/1.0 (+https://winvex.pages.dev)',Accept:'application/json'},signal:AbortSignal.timeout(10000),redirect:'manual'})
  if(!res.ok)throw Error('FoxCoin info HTTP '+res.status)
  const {status,data}=await res.json()
  if(status!=='ok'||data?.service_id!=='64a9c1b9030d'||data.owner_id!==8716738710||
     !Number.isFinite(data.balance)||!Number.isFinite(data.in_hold)||data.maintenance)
    throw Error('Service unavailable')
  return Math.max(0,data.balance-Math.max(0,data.in_hold))
}

export async function settle(job,queue,token,check=available,send=transfer){
  if(job.auto!==true||!Number.isSafeInteger(job.uid)||job.uid<1||!Number.isSafeInteger(job.amount)||
     job.amount<1||!job.id||!['queued','processing'].includes(job.status))return
  if(job.status==='queued'){
    if(Date.now()-job.at>120000)return queue('autoReject',job)
    let funds
    try{funds=await check(token)}catch{return queue('autoReject',job)}
    if(funds<job.amount)return queue('autoReject',job,{empty:true})
  }
  const claim=await queue('autoClaim',job)
  if(!claim.ok)return
  let tx
  try{
    tx=await send(job,token)
  }catch(e){
    // A retry might follow a completed payment. Never release the hold on an ambiguous result.
    if(claim.attempt===1&&[400,401,403,404,410,429].includes(e.http)){
      let empty=false
      if(e.http===400){
        try{empty=await check(token)<job.amount}catch{}
      }
      return queue('autoReject',job,{first:true,empty})
    }
    throw e
  }
  const done=await queue('paid',job,{tx})
  if(!done.ok)throw Error('Receipt confirmation pending')
  return done
}
