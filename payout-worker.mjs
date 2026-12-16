import {readFileSync} from 'node:fs'
import {sign} from 'node:crypto'
import {settle} from './auto-payout.mjs'
const key=readFileSync('winvex-sync.pem')
const token=readFileSync('.env','utf8').split(/\r?\n/).find(x=>x.startsWith('FOXCOIN_KEY='))?.slice(12).trim()
if(!token)throw Error('FOXCOIN_KEY missing')
async function queue(op,job={},extra={}){
  const body=JSON.stringify({at:Date.now(),purpose:'withdrawal',op,auto:true,uid:job.uid,id:job.id,amount:job.amount,...extra})
  const signature=sign('sha256',Buffer.from(body),{key,dsaEncoding:'ieee-p1363'}).toString('base64')
  const res=await fetch('https://winvex.pages.dev/reconcile',{method:'POST',body,redirect:'error',
    headers:{'Content-Type':'application/json','X-Receipt-Signature':signature},signal:AbortSignal.timeout(10000)})
  if(!res.ok)throw Error('Queue HTTP '+res.status)
  return res.json()
}
if(!process.argv.includes('--live'))throw Error('Explicit --live required')
let lastLog=0
while(true){
  try{
    const {jobs}=await queue('autoList')
    if(!Array.isArray(jobs))throw Error('Worker endpoint not ready')
    if(jobs.length||Date.now()-lastLog>60000){
      console.log(new Date().toISOString(),'Auto worker online, jobs:',jobs.length)
      lastLog=Date.now()
    }
    for(const job of jobs){
      try{await settle(job,queue,token)}
      catch(e){console.error(new Date().toISOString(),'Check pending payment:',e.message)}
    }
  }catch(e){console.error(new Date().toISOString(),e.message)}
  await new Promise(resolve=>setTimeout(resolve,5000))
}
