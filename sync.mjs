import {readFileSync} from 'node:fs'
import {sign,createHash} from 'node:crypto'
import {refunded} from './receipts.js'
const key=readFileSync('winvex-sync.pem')
const token=readFileSync('.env','utf8').split(/\r?\n/).find(x=>x.startsWith('FOXCOIN_KEY='))?.slice(12).trim()
if(!token)throw Error('FOXCOIN_KEY missing')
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
    const body=JSON.stringify({at:Date.now(),records:records.slice(i,i+40)})
    const signature=sign('sha256',Buffer.from(body),{key,dsaEncoding:'ieee-p1363'}).toString('base64')
    const result=await fetch('https://winvex.pages.dev/reconcile',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json','X-Receipt-Signature':signature},body})
    if(!result.ok)throw Error('WINVEX HTTP '+result.status)
    const {credited,registered}=await result.json()
    console.log(new Date().toISOString(), 'eligible',records.length,'registered',registered,'credited',credited)
  }
}
do{
  try{await run()}catch(e){console.error(e.message,e.cause?.code||'');if(process.argv.includes('--once'))process.exitCode=1}
  if(process.argv.includes('--once'))break
  await new Promise(resolve=>setTimeout(resolve,20000))
}while(true)
