import {readFileSync} from 'node:fs'
const {CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,FOXCOIN_KEY,WINVEX_SYNC_KEY,AUTO_KEY}=process.env
import {createPrivateKey,createPublicKey} from 'node:crypto'
import pub from './payout-public.js'
const signing=createPrivateKey({key:Buffer.from(AUTO_KEY,'base64'),format:'der',type:'pkcs8'})
if(!createPublicKey(signing).equals(createPublicKey({key:pub,format:'jwk'})))throw Error('Incorrect payout key')
if(!account||!token||!FOXCOIN_KEY||!WINVEX_SYNC_KEY)throw Error('Missing deployment secret')
const base='https://api.cloudflare.com/client/v4/accounts/'+account.trim()+'/workers/scripts/winvex-receipts'
async function put(path,body,json=false){
 const headers={Authorization:'Bearer '+token.trim()}
 if(json)headers['Content-Type']='application/json'
 const response=await fetch(base+path,{method:'PUT',headers,body,redirect:'error'})
 const result=await response.json()
 if(!result.success){console.log('Cloudflare reason', JSON.stringify(result.errors).replace(/[A-Za-z0-9_-]{20,}/g,'[redacted]').slice(0,300));throw Error('Cloudflare '+response.status+' '+result.errors.map(e=>e.code).join(','))}
 console.log(path?'Schedule configured':'Worker uploaded')
}
function upload(secrets){
const form=new FormData()
const metadata={main_module:'worker.mjs',compatibility_date:'2025-04-01',
 bindings:Object.entries(secrets).map(([name,text])=>({name,type:'secret_text',text:text.trim()}))}
form.set('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}))
for(const file of ['worker.mjs','auto-payout.mjs','transfer.mjs'])form.set(file,new Blob([readFileSync(file)],{type:'application/javascript+module'}),file)
return put('',form)
}
const list=await fetch(base.slice(0,base.lastIndexOf('/')),{headers:{Authorization:'Bearer '+token.trim()},redirect:'error'})
const scripts=(await list.json()).result
if(!list.ok||!Array.isArray(scripts))throw Error('List scripts HTTP '+list.status)
if(!scripts.some(s=>s.id==='winvex-receipts')){
 console.log('stage create without secrets')
 await upload({})
}
console.log('stage configure secrets')
const PROBE=crypto.randomUUID()
await upload({FOXCOIN_KEY,WINVEX_SYNC_KEY,AUTO_KEY,PROBE})
await put('/schedules',JSON.stringify([{cron:'* * * * *'}]),true)
const info=await fetch(base.split('/scripts/')[0]+'/subdomain',{headers:{Authorization:'Bearer '+token.trim()}})
const zone=(await info.json()).result?.subdomain
if(/^[a-z0-9-]+$/.test(zone||'')){
 for(const ms of [15000,20000,30000]){
 await new Promise(resolve=>setTimeout(resolve,ms))
 const res=await fetch('https://winvex-receipts.'+zone+'.workers.dev/',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+PROBE}})
 const answer=await res.text()
 console.log('stage probe',res.status,/^[a-zA-Z0-9 .:]{1,45}$/.test(answer.trim())?answer.trim():answer.match(/\b1\d{3}\b/)?.[0]||'unavailable')
 if(res.ok)break
 }
 const schedules=await fetch(base+'/schedules',{headers:{Authorization:'Bearer '+token.trim()}})
 console.log('stage cron',schedules.status,JSON.stringify(await schedules.json()).includes('* * * * *'))
}else console.log('stage subdomain',info.status)
