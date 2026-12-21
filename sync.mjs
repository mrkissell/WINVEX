import {relay} from './relay.mjs'
import {readFileSync} from 'node:fs'
import {sign,createHash} from 'node:crypto'
import {refunded} from './receipts.js'
const cloud=process.env.GITHUB_ACTIONS==='true'
const key=cloud?process.env.WINVEX_SYNC_KEY:readFileSync('winvex-sync.pem')
if(!key)throw Error('Missing sync signing key')
const token=cloud?process.env.FOXCOIN_KEY?.trim():readFileSync('.env','utf8').split(/\r?\n/).find(x=>x.startsWith('FOXCOIN_KEY='))?.slice(12).trim()
if(!token)throw Error('FOXCOIN_KEY missing')
async function publish(body){
    const signature=sign('sha256',Buffer.from(body),{key,dsaEncoding:'ieee-p1363'}).toString('base64')
    const result=await relay({signal:AbortSignal.timeout(12000),
      headers:{...(cloud?{'X-Winvex-Sync':'actions'}:{}),'Content-Type':'application/json','X-Receipt-Signature':signature},body})
    if(!result.ok)throw Error('WINVEX HTTP '+result.status)
    return result
}
async function syncTreasury(){
  const res=await fetch('https://foxcoin-185-200-243-220.sslip.io/api/service/info',{
    headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000),redirect:'error'})
  if(!res.ok)throw Error('FoxCoin info HTTP '+res.status)
  const {status,data}=await res.json()
  if(status!=='ok'||data?.service_id!=='64a9c1b9030d'||data.owner_id!==8716738710||
     !Number.isFinite(data.balance)||!Number.isFinite(data.in_hold))throw Error('Unexpected service info')
  const result=await publish(JSON.stringify({purpose:'treasury',at:Date.now(),service:data.service_id,
    balance:data.balance,hold:data.in_hold}))
  if(!(await result.json()).saved)throw Error('Treasury not confirmed')
  console.log(new Date().toISOString(),'Treasury verified')
}
async function run(){
  let offset=0
  const records=[]
  for(let n=0;n<100;n++){
    const res=await fetch('https://foxcoin-185-200-243-220.sslip.io/api/service/history?limit=100&offset='+offset,
      {headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000),redirect:'error'})
    if(!res.ok)throw Error('FoxCoin HTTP '+res.status)
    const data=await res.json()
    if(data.status!=='ok'||!Array.isArray(data.data))throw Error('Unexpected history')
    for(const r of data.data){
      if(r.service_id!=='64a9c1b9030d'||r.side!=='to_service'||Date.parse(r.created_at)<Date.parse('2026-12-16T14:50:00Z'))continue
      if(createHash('sha256').update(r.unique_id).digest('hex')===refunded)continue
      const {user_id,service_id,side,unique_id,created_at,sum}=r
      records.push({user_id,service_id,side,unique_id,created_at,sum})
    }
    if(data.next_offset==null)break
    if(!Number.isInteger(data.next_offset)||data.next_offset<=offset||n===99)throw Error('Pagination error')
    offset=data.next_offset
  }
  for(let i=0;i<Math.max(1,records.length);i+=40){
    const body=JSON.stringify({purpose:'deposits',complete:i+40>=records.length,at:Date.now(),records:records.slice(i,i+40)})
    const result=await publish(body)
    const {credited,registered}=await result.json()
    if(!Number.isInteger(credited)||!Number.isInteger(registered))throw Error('Missing sync confirmation')
    if(cloud){if(i+40>=records.length)console.log('Deposit sync confirmed');continue}
    console.log(new Date().toISOString(), 'eligible',records.length,'registered',registered,'credited',credited)
  }
}
do{
  const tasks=process.argv.includes('--treasury-only')?[syncTreasury]:[run,syncTreasury]
  await Promise.all(tasks.map(async task=>{
    try{await task()}catch(e){
      if(cloud)console.error(task.name,/^(FoxCoin( info)? HTTP|WINVEX HTTP) [0-9]{3}$/.test(e.message)?e.message:'Sync failed',e.cause?.code||'')
      else console.error(new Date().toISOString(),task.name,e.message,e.cause?.code||'')
      if(process.argv.includes('--once'))process.exitCode=1
    }
  }))
  if(process.argv.includes('--once'))break
  await new Promise(resolve=>setTimeout(resolve,20000))
}while(true)
