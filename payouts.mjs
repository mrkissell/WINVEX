import {readFileSync} from 'node:fs'
import {sign} from 'node:crypto'
import {createInterface} from 'node:readline/promises'
import {stdin,stdout} from 'node:process'
import {transfer} from './transfer.mjs'
const key=readFileSync('winvex-sync.pem')
const token=readFileSync('.env','utf8').split(/\r?\n/).find(x=>x.startsWith('FOXCOIN_KEY='))?.slice(12).trim()
if(!token)throw Error('FOXCOIN_KEY missing')
async function queue(op,job={},tx){
  const body=JSON.stringify({at:Date.now(),purpose:'withdrawal',op,uid:job.uid,id:job.id,amount:job.amount,tx})
  const signature=sign('sha256',Buffer.from(body),{key,dsaEncoding:'ieee-p1363'}).toString('base64')
  const res=await fetch('https://winvex.pages.dev/reconcile',{method:'POST',body,redirect:'error',
    headers:{'Content-Type':'application/json','X-Receipt-Signature':signature},signal:AbortSignal.timeout(15000)})
  if(!res.ok)throw Error('Queue unavailable')
  return res.json()
}
const rl=createInterface({input:stdin,output:stdout})
try{
  const {jobs}=await queue('list')
  if(process.argv.includes('--count')){console.log('Queue:',jobs.length);process.exit(0)}
  if(!jobs.length)console.log('Заявок нет.')
  for(const job of jobs){
    console.log('Telegram ID',job.uid,'·',job.amount,'FC ·',job.id)
    const retry=job.status==='processing'
    if(retry)console.log('Предыдущая операция не подтверждена. Проверьте историю FoxCoin. Повтор использует тот же ключ выплаты.')
    const confirm=(retry?'RETRY ':'PAY ')+job.amount
    const answer=await rl.question('Для выплаты введите '+confirm+(retry?'':' или CANCEL для возврата в WINVEX')+'. Enter — пропустить. ')
    if(answer==='CANCEL'&&!retry){
      console.log((await queue('decline',job)).ok?'Возвращено в WINVEX':'Статус изменился')
      continue
    }
    if(answer!==confirm)continue
    if(!retry&&!(await queue('claim',job)).ok){console.log('Статус изменился. Выплата пропущена.');continue}
    const tx=await transfer(job,token)
    console.log('FoxCoin подтвердил операцию',tx)
    if(!(await queue('paid',job,tx)).ok)throw Error('Queue update failed')
    console.log('Выплата записана в WINVEX.')
  }
}catch(e){
  console.error('Обработка остановлена. Проверьте статус заявки и историю FoxCoin. Не переводите повторно вручную.',e.message)
  process.exitCode=1
}finally{rl.close()}
