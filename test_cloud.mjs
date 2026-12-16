import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {onRequestPost} from './functions/api.js'
test('Telegram, D1, duplicate receipt, replay and admin',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const env={BOT_TOKEN:'testing',FOXCOIN_KEY:'testing',DB:{prepare(sql){
    const stmt=db.prepare(sql)
    return {bind(...args){return {first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})}},
      run:()=>stmt.run(),first:()=>stmt.get()}
  }}}
  const user=JSON.stringify({id:42}),auth_date=String(Math.floor(Date.now()/1000))
  const key=createHmac('sha256','WebAppData').update(env.BOT_TOKEN).digest()
  const hash=createHmac('sha256',key).update('auth_date='+auth_date+'\nuser='+user).digest('hex')
  const auth=new URLSearchParams({auth_date,user,hash}).toString()
  const row={user_id:42,service_id:'64a9c1b9030d',unique_id:'pay',side:'to_service',sum:12.25,created_at:new Date(Date.now()+1000).toISOString()}
  t.mock.method(globalThis,'fetch',async()=>Response.json({status:'ok',data:[row,row,{...row,user_id:7,unique_id:'other'}]}))
  const send=(action,version=0)=>onRequestPost({env,request:new Request('https://example.org/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({auth,action,version})})})
  assert.equal((await send('admin')).status,403)
  assert.equal((await (await send('view')).json()).score,'12.25')
  db.exec("UPDATE winvex_v2 SET data=json_set(data,'$.checked',0)")
  assert.equal((await (await send('view')).json()).score,'12.25')
  for(let i=0;i<2;i++){
    const state=await (await send('mines')).json()
    assert.equal(state.score,'2.25')
    assert.equal(state.game.bombs,undefined)
  }
})
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
test('FoxCoin link stays active when reconciliation is unavailable',async()=>{
  const html=readFileSync('public/index.html','utf8')
  assert.equal(html,readFileSync('index.html','utf8'))
  const url=html.match(/id="pay"[^>]+href="([^"]+)"/)[1]
  assert.equal(url,'https://t.me/foxcoingame_bot/app?startapp=service_64a9c1b9030d')
  const nodes={},get=id=>nodes[id]??={classList:{toggle(){}}}
  let opened
  const context=vm.createContext({document:{getElementById:get,addEventListener(){}},
    window:{Telegram:{WebApp:{ready(){},expand(){},openTelegramLink(u){opened=u}}}},
    location:{protocol:'file:'},requestAnimationFrame(){},setInterval(){}})
  vm.runInContext(html.split('<script>')[1].split('</script>')[0],context)
  vm.runInContext("state={score:'0',payments:[],enabled:false,demo:false,admin:true,syncIssue:'config'};draw()",context)
  assert.ok(!get('pay').hidden&&!get('pay').disabled&&!get('sync').disabled)
  assert.match(get('help').textContent,/FOXCOIN_KEY/)
  get('pay').onclick({currentTarget:{href:url},preventDefault(){}})
  assert.equal(opened,url)
})
import {onRequestPost as reconcile} from './functions/reconcile.js'
import {sign} from 'node:crypto'
test('signed receipt batch, duplicate, tamper and wrong service',{skip:!process.env.SIGN_TEST},async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)")
  db.prepare("INSERT INTO winvex_v2 VALUES(?,?)").run(42,JSON.stringify({score:0,total:0,receipts:[],joined:1}))
  const env={DB:{prepare(sql){
    const stmt=db.prepare(sql)
    return {bind(...args){return {first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})}},run:()=>stmt.run()}
  }}}
  const r={user_id:42,service_id:'64a9c1b9030d',unique_id:'synthetic',side:'to_service',sum:10,created_at:new Date().toISOString()}
  const body=JSON.stringify({at:Date.now(),records:[r,r,{...r,unique_id:'b',service_id:'x'}]})
  const signature=sign('sha256',Buffer.from(body),{key:readFileSync('../winvex-sync.pem'),dsaEncoding:'ieee-p1363'}).toString('base64')
  const send=b=>reconcile({env,request:new Request('https://example.org/reconcile',{method:'POST',headers:{'X-Receipt-Signature':signature},body:b})})
  assert.equal((await send(body+' ')).status,403)
  assert.equal((await (await send(body)).json()).credited,1)
  assert.equal((await (await send(body)).json()).credited,0)
  assert.equal(JSON.parse(db.prepare('SELECT data FROM winvex_v2').get().data).score,10000000)
})
import {reserve,processJob} from './withdrawals.js'
import {transfer} from './transfer.mjs'
test('withdrawal validation, cancellation, claim and settlement',async t=>{
  const s={score:12500000,version:0}
  const cmd={action:'withdraw',version:0,amount:12}
  for(const amount of [0,-1,1.1,13,'10',null])assert.ok(reserve(s,{...cmd,amount}))
  assert.equal(reserve(s,cmd),undefined)
  assert.equal(s.score,500000)
  assert.ok(reserve(s,cmd))
  assert.ok(reserve(s,{action:'cancelWithdrawal',version:1,id:'wrong'}))
  assert.equal(reserve(s,{action:'cancelWithdrawal',version:1,id:s.pending.id}),undefined)
  assert.equal(s.score,12500000)
  reserve(s,{...cmd,version:2})
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(42,JSON.stringify(s))
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    return {bind(...args){return {first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})}},all:()=>({results:stmt.all()})}
  }}
  const [job]=(await processJob(d1,{op:'list'})).jobs
  assert.equal(job.uid,42)
  const run=op=>processJob(d1,{...job,op,tx:'out-1'})
  assert.ok((await run('claim')).ok)
  assert.ok(!(await run('claim')).ok)
  assert.ok(!(await run('decline')).ok)
  const read=()=>JSON.parse(db.prepare('SELECT data FROM winvex_v2').get().data)
  assert.ok(reserve(read(),{action:'cancelWithdrawal',version:4,id:job.id}))
  assert.ok((await run('paid')).ok)
  assert.ok(!(await run('paid')).ok)
  assert.equal(read().score,500000)
  assert.equal(read().withdrawals[0].tx,'out-1')
})
test('mock transfer retries preserve payment key and verify recipient',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    requests.push(JSON.parse(opts.body))
    if(requests.length===1)throw Error('timeout')
    return Response.json({status:'ok',data:{user_id:requests.length===2?7:42,sum:5,unique_id:'out'}})
  })
  const job={uid:42,amount:5,id:'order-123'}
  await assert.rejects(transfer(job,'test'),/timeout/)
  await assert.rejects(transfer(job,'test'),/Unconfirmed/)
  assert.equal(await transfer(job,'test'),'out')
  for(const req of requests)assert.deepEqual(req,{user_id:42,sum:5,idempotency_key:'winvex-order-123'})
})
