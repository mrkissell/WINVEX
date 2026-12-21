import {readFileSync} from 'node:fs'
const {CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,FOXCOIN_KEY,WINVEX_SYNC_KEY}=process.env
if(!account||!token||!FOXCOIN_KEY||!WINVEX_SYNC_KEY)throw Error('Missing deployment secret')
const base='https://api.cloudflare.com/client/v4/accounts/'+account.trim()+'/workers/scripts/winvex-receipts'
async function checkAccess(){
 const headers={Authorization:'Bearer '+token.trim()}
 const known=[['3f1e','WINVEX Pages Deploy'],['f4be','w1nvex build token'],['cf5e','winvex build token']]
 console.log('Dashboard match:',known.find(([suffix])=>token.trim().endsWith(suffix))?.[1]||'none')
 const project=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account.trim()+'/pages/projects/winvex',{headers,redirect:'error'})
 console.log('WINVEX Pages project:',project.status)
 const verified=await fetch('https://api.cloudflare.com/client/v4/user/tokens/verify',{headers,redirect:'error'})
 const info=await verified.json()
 console.log('Token active:',info.result?.status==='active','Account ID format:',/^[a-f0-9]{32}$/i.test(account.trim()))
 for(const service of ['pages/projects','workers/scripts']){
   const res=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account.trim()+'/'+service,{headers,redirect:'error'})
   console.log(service,'status',res.status)
 }
}
async function put(path,body,json=false){
 const headers={Authorization:'Bearer '+token.trim()}
 if(json)headers['Content-Type']='application/json'
 const response=await fetch(base+path,{method:'PUT',headers,body,redirect:'error'})
 const result=await response.json()
 if(!result.success){await checkAccess();console.log('Cloudflare reason', JSON.stringify(result.errors).replace(/[A-Za-z0-9_-]{20,}/g,'[redacted]').slice(0,300));throw Error('Cloudflare '+response.status+' '+result.errors.map(e=>e.code).join(','))}
 console.log(path?'Schedule configured':'Worker uploaded')
}
const form=new FormData()
const metadata={main_module:'worker.mjs',compatibility_date:'2025-04-01',
 bindings:Object.entries({FOXCOIN_KEY,WINVEX_SYNC_KEY}).map(([name,text])=>({name,type:'secret_text',text:text.trim()}))}
form.set('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}))
form.set('worker.mjs',new Blob([readFileSync('worker.mjs')],{type:'application/javascript+module'}),'worker.mjs')
await put('',form)
await put('/schedules',JSON.stringify([{cron:'* * * * *'}]),true)
