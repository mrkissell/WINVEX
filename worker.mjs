import {settle,available} from './auto-payout.mjs'
const service='64a9c1b9030d'
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function publisher(secret,scope){
 const pem=secret.replace(/-----[^-]+-----|\s/g,'')
 const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'ECDSA',namedCurve:'P-256'},false,['sign'])
 return async function publish(data){
   const body=JSON.stringify({...data,source:'worker',at:Date.now()})
   const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(body))
   const response=await fetch('https://winvex.pages.dev/reconcile',{method:'POST',redirect:'manual',body,
     headers:{'Content-Type':'application/json','X-Winvex-Sync':scope,'X-Receipt-Signature':btoa(String.fromCharCode(...new Uint8Array(sig)))},
     signal:AbortSignal.timeout(8500)})
   if(!response.ok)throw Error('Reconciliation HTTP '+response.status)
   return response.json()
 }
}
async function payouts(env){
 const token=env.FOXCOIN_KEY.trim()
 const post=await publisher(env.AUTO_KEY,'payout')
 const queue=(op,job={},extra={})=>post({purpose:'withdrawal',op,auto:true,uid:job.uid,id:job.id,amount:job.amount,...extra})
 // Only advertise availability after a successful service identity and maintenance check.
 await available(token)
 const {jobs}=await queue('autoList')
 if(!Array.isArray(jobs))throw Error('Queue unavailable')
 for(const job of jobs){
   try{await settle(job,queue,token)}
   catch{console.error('Payout awaiting confirmation')}
 }
}
async function cycle(env){
 const publish=await publisher(env.WINVEX_SYNC_KEY,'actions')
 async function fox(path){
   const response=await fetch('https://foxcoin-185-200-243-220.sslip.io/api/service/'+path,{
     headers:{Authorization:'Bearer '+env.FOXCOIN_KEY.trim(),'User-Agent':'WINVEX/1.0 (+https://winvex.pages.dev)',Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(9500)})
   if(response.status===403){
     const body=await response.text()
     const code=body.match(/error code: (1\d{3})/i)?.[1]
     throw Error('FoxCoin HTTP 403 '+(code|| (response.headers.get('content-type')?.includes('json')?'JSON':'other')))
   }
   if(!response.ok)throw Error('FoxCoin HTTP '+response.status)
   const data=await response.json()
   if(data.status!=='ok')throw Error('Unexpected response')
   return data
 }
 async function history(){
   let offset=0
   for(let n=0;n<40;n++){
     const page=await fox('history?limit=100&offset='+offset)
     if(!Array.isArray(page.data))throw Error('Invalid history')
     const records=page.data.filter(r=>r.side==='to_service'&&r.service_id===service&&Date.parse(r.created_at)>=Date.parse('2026-12-16T14:50:00Z'))
       .map(({user_id,service_id,side,unique_id,created_at,sum})=>({user_id,service_id,side,unique_id,created_at,sum}))
     for(let i=0;i<Math.max(1,records.length);i+=40){
       const result=await publish({purpose:'deposits',records:records.slice(i,i+40),complete:page.next_offset==null&&i+40>=records.length})
       if(!Number.isInteger(result.credited))throw Error('Not confirmed')
     }
     if(page.next_offset==null)return
     if(!Number.isInteger(page.next_offset)||page.next_offset<=offset)throw Error('Invalid offset')
     offset=page.next_offset
   }
   throw Error('Incomplete history')
 }
 async function treasury(){
   const {data}=await fox('info')
   if(data?.service_id!==service||data.owner_id!==8716738710)throw Error('Unexpected service')
   const result=await publish({purpose:'treasury',service,balance:data.balance,hold:data.in_hold})
   if(!result.saved)throw Error('Not saved')
 }
 const results=await Promise.allSettled([history(),treasury()])
 const status=r=>r.status==='fulfilled'?'ok':/^(FoxCoin HTTP [0-9]+( [a-zA-Z0-9]+)?|Reconciliation HTTP \d+|Unexpected service|Not saved|Unexpected response)$/.test(r.reason.message)?r.reason.message:'failed '+r.reason.name
 await publish({purpose:'workerReport',cash:status(results[1]),history:status(results[0])})
 for(const result of results)if(result.status==='rejected')throw result.reason
}
export default {
 async fetch(request,env){
   if(!env.PROBE||request.method!=='POST'||request.headers.get('Authorization')!=='Bearer '+env.PROBE)return new Response(null,{status:404})
   try{await cycle(env);return new Response('ok')}
   catch(e){return new Response(/^(FoxCoin HTTP [0-9]+( [a-zA-Z0-9]+)?|Reconciliation HTTP \d+|Unexpected service|Not saved|Unexpected response)$/.test(e.message)?e.message:e.name+' '+String(e.stack).match(/worker.mjs:\d+/)?.[0])}
 },
 async scheduled(event,env){
   const tick=()=>Promise.allSettled([cycle(env),payouts(env)])
   const results=(await Promise.all([tick(),delay(30000).then(tick)])).flat()
   for(const result of results)if(result.status==='rejected')throw result.reason
 }
}
