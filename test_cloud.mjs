import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {onRequestPost} from './functions/api.js'
test('Telegram, D1, duplicate receipt, replay and admin',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const env={BOT_TOKEN:'testing',FOXCOIN_KEY:'testing',DB:{batch:qs=>qs.map(q=>q.run()),prepare(sql){
    const stmt=db.prepare(sql)
    return {bind(...args){return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}},
      all:()=>({results:stmt.all()}),run:()=>stmt.run(),first:()=>stmt.get()}
  }}}
  const user=JSON.stringify({id:42}),auth_date=String(Math.floor(Date.now()/1000))
  const key=createHmac('sha256','WebAppData').update(env.BOT_TOKEN).digest()
  const hash=createHmac('sha256',key).update('auth_date='+auth_date+'\nuser='+user).digest('hex')
  const auth=new URLSearchParams({auth_date,user,hash}).toString()
  const row={user_id:42,service_id:'64a9c1b9030d',unique_id:'pay',side:'to_service',sum:12.25,created_at:new Date(Date.now()+1000).toISOString()}
  t.mock.method(globalThis,'fetch',async()=>Response.json({status:'ok',data:[row,row,{...row,user_id:7,unique_id:'other'}]}))
  const send=(action,version=0,termsId=2,extra={})=>onRequestPost({env,request:new Request('https://example.org/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({auth,action,version,termsId,limitRevision:2,stake:"10",mines:3,...extra})})})
  assert.equal((await send('polar',0,2,{op:'spin',amount:'1',rev:0})).status,403)
  assert.equal((await send('analytics')).status,403)
  assert.equal((await send('admin')).status,403)
  assert.equal((await send('fundReserve')).status,403)
  assert.equal((await send('grantTest')).status,403)
  assert.equal((await send('scenario')).status,403)
  assert.equal((await send('rates')).status,403)
  assert.equal((await send('treasury')).status,403)
  assert.equal((await send('setRate')).status,403)
  assert.equal((await send('risk')).status,403)
  assert.equal((await send('setRisk')).status,403)
  assert.equal((await send('pauseAll')).status,403)
  assert.equal((await (await send('view')).json()).score,'12.25')
  db.exec("UPDATE winvex_v2 SET data=json_set(data,'$.checked',0)")
  assert.equal((await (await send('view')).json()).score,'12.25')
  const view=await (await send('view')).json()
  assert.equal(view.rates,undefined)
  assert.equal(view.terms.mines,2)
  assert.equal(view.firstPicks.length,24)
  const stale=await (await send('mines',0,97)).json()
  assert.ok(stale.error)
  assert.doesNotMatch(JSON.stringify(stale),/rates|rtp/i)
  assert.ok((await (await send('mines')).json()).error)
  await writeTreasury(env.DB,{at:Date.now(),service:'64a9c1b9030d',balance:100,hold:0})
  const rule={enabled:true,stake:'10',payout:'30'}
  await riskPanel(env.DB,{action:'setRisk',revision:1,reserve:'10',crash:rule,mines:rule})
  const before=db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data
  for(const action of ['crash','mineOffer','ladder',...instantKinds]){
    for(const test of [true,false]){
      const denied=await (await send(action,0,2,{test,commit:view.commit,client:'test-client-123'})).json()
      assert.match(denied.error,['crash','number'].includes(action)?(test?/администраторам/:/Обновите условия/):/удалена/)
    }
  }
  assert.equal(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data,before)
  assert.equal((await (await send('view')).json()).score,'12.25')
  await (await import('./management.js')).ensure(env.DB)
  db.exec('SAVEPOINT mountain')
  for(const width of [2,3,4]){
    const get=()=>JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data)
    const run=async(action,extra={})=>(await send(action,get().version,2,extra)).json()
    const startPass=()=>run('pass',{width,gameVersion:'pass1',test:false,commit:get().nextDraw.hash,client:'pass-test-123',stake:'1'})
    const wallet=get().score
    let step=await startPass()
    assert.equal(step.game?.kind,'pass',JSON.stringify(step.error))
    assert.equal(step.game.traps,undefined)
    const {id:roundId,traps}=get().game
    assert.ok((await run('cash',{roundId})).error)
    assert.ok((await run('passStep',{roundId,cell:width})).error)
    assert.ok((await startPass()).error)
    for(let i=0;i<6;i++){
      const cell=(traps[i]+1)%width
      const rev=get().version
      step=await run('passStep',{roundId,cell})
      if(i<5)assert.equal(step.game?.opened.length,i+1,step.error)
      const replay=await (await send('passStep',rev,2,{roundId,cell})).json()
      assert.ok(replay.error)
    }
    assert.equal(step.game,null)
    const detail=JSON.parse(db.prepare('SELECT detail FROM round_events WHERE bet=? ORDER BY seq DESC LIMIT 1').get(roundId).detail)
    const verifyPass=(await import('./public/proof.js')).verify
    assert.ok(await verifyPass(db.prepare('SELECT * FROM winvex_bets WHERE id=?').get(roundId),detail))
    assert.equal(get().score,wallet-1e6+Math.floor(900000*width**6/(width-1)**6))
    assert.equal(db.prepare('SELECT count(*) n FROM round_events WHERE bet=?').get(roundId).n,7)
    await startPass()
    const last=get().game
    const loss=await run('passStep',{roundId:last.id,cell:last.traps[0]})
    assert.equal(loss.lastRound.lost,true)
    assert.equal(loss.lastRound.payout,0)
    await startPass()
    const next=get().game
    await run('passStep',{roundId:next.id,cell:(next.traps[0]+1)%width})
    const paid=await run('cash',{roundId:next.id})
    assert.equal(paid.lastRound.payout,Math.floor(900000*width/(width-1)))
    assert.ok((await run('cash',{roundId:next.id})).error)
  }
  const readPass=()=>JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data)
  const mainBefore=readPass().score
  const passAction=async(action,extra)=>(await send(action,readPass().version,2,extra)).json()
  const prize=readPass().prizes[0]
  const bonusPass=await passAction('pass',{width:3,stake:'1',test:false,bonus:true,prizeAt:prize.at,prizePeriod:prize.period,commit:readPass().nextDraw.hash,client:'bonus-pass-123',gameVersion:'pass1'})
  assert.ok(bonusPass.game?.bonus,bonusPass.error)
  const bonusGame=readPass().game
  await passAction('passStep',{roundId:bonusGame.id,cell:bonusGame.traps[0]})
  assert.equal(readPass().score,mainBefore)
  assert.equal(readPass().prizes[0].left,prize.left-1000000)
  const current=()=>JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data)
  const slot=async(op,rev)=>(await send('express',0,2,{rules:'express9',op,rev,amount:'1'})).json()
  const original=current()
  const paid=await slot('spin',0)
  assert.equal(paid.rev,1,JSON.stringify(paid))
  assert.equal(current().score,original.score-1e6+paid.round.payout)
  assert.ok((await slot('spin',0)).error)
  db.exec("UPDATE winvex_v2 SET data=json_set(data,'$.express.left',9) WHERE uid=42")
  for(let rev=1;rev<=9;rev++){
    const before=current()
    const next=await slot('free',rev)
    assert.equal(next.round.left,9-rev)
    assert.equal(current().score,before.score+next.round.payout)
  }
  assert.ok((await slot('free',10)).error)
  assert.equal(db.prepare("SELECT sum(stake) total FROM winvex_bets WHERE kind='express'").get().total,1e6)
  for(let target=0;target<5;target++){
    const base=current().score
    const toss=await (await send('pier',0,2,{op:'throw',rules:'pier1',target,amount:'1',rev:target})).json()
    assert.equal(toss.rev,target+1,JSON.stringify(toss))
    assert.equal(current().score,base-1e6+toss.last.payout)
    const retry=await (await send('pier',0,2,{op:'throw',rules:'pier1',target,amount:'1',rev:target})).json()
    assert.ok(retry.error)
  }
  db.exec('ROLLBACK TO mountain; RELEASE mountain')
  const start={gameVersion:'amber1',mines:1,commit:view.commit,client:'test-client-123'}
  let v=await (await send('mines',view.version,2,start)).json()
  assert.equal(v.score,'2.25',JSON.stringify(v))
  assert.equal(v.game.bombs,undefined)
  assert.ok((await (await send('mines',view.version,2,start)).json()).error)
  const bomb=JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data).game.bombs[0]
  for(let cell=0;cell<25;cell++){
    if(cell===bomb)continue
    v=await (await send('open',v.version,2,{cell})).json()
  }
  assert.equal(v.game,null)
  assert.equal(v.lastRound.payout,217440000)
  assert.equal(v.score,'219.69')
  assert.equal((await (await send('cash',v.version)).json()).score,'219.69')
  assert.equal((await send('mines',v.version,2,{...start,test:true,admin:true})).status,403)
  db.exec(`UPDATE winvex_v2 SET data=json_set(data,'$.practice',json('{"score":12000000,"game":{"kind":"mines","id":"legacy","opened":[]}}'),'$.lastRound',json('{"test":true}'),'$.result','Тест') WHERE uid=42`)
  for(const action of ['open','cash'])assert.equal((await send(action,v.version)).status,403)
  const normal=await (await send('view')).json()
  for(const k of ['testScore','scenarios','testCrashMax'])assert.equal(k in normal,false)
  assert.equal(normal.lastRound,null)
  assert.equal(normal.result,'')
  assert.equal(normal.game,null)
  assert.equal(normal.score,'219.69')
  const saved=JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data)
  assert.equal(saved.practice.suspendedGame.id,'legacy')
  assert.equal(saved.practice.score,12000000)
  for(const id of [8716738710,6036759969,5902905385]){
    const user=JSON.stringify({id})
    const hash=createHmac('sha256',key).update('auth_date='+auth_date+'\nuser='+user).digest('hex')
    const auth=new URLSearchParams({auth_date,user,hash}).toString()
    const member=await (await send('view',0,2,{auth})).json()
    assert.equal(member.admin,true)
    assert.equal(member.testScore,'0')
    for(const action of ['grantTest','scenario'])
      assert.equal((await send(action,0,2,{auth,target:42})).status,403)
    const grant=await send('grantTest',0,2,{auth,target:id,amount:'15',revision:0})
    assert.equal(grant.status,200)
    const round=await (await send('mines',member.version,2,{auth,...start,test:true})).json()
    assert.equal(round.game?.test,true,JSON.stringify(round))
    assert.equal(round.testScore,'5')
    assert.equal(round.score,member.score)
  }
  const config={action:'setLuck',scope:'first-pick',enabled:true,chance:100,revision:0}
  assert.ok((await ratesPanel(env.DB,{...config,chance:19})).error)
  await ratesPanel(env.DB,config)
  const fresh=await (await send('view')).json()
  assert.equal(fresh.firstChance,100)
  assert.equal(fresh.firstQuote,0.9)
  const terms={...start,mines:24,commit:fresh.commit}
  assert.ok((await (await send('mines',fresh.version,2,terms)).json()).error)
  const active=await (await send('mines',fresh.version,2,{...terms,firstChance:100,luckRevision:fresh.luckRevision})).json()
  assert.equal(active.game.nextPick,0.9)
  assert.equal(active.score,'209.69')
  await ratesPanel(env.DB,{...config,chance:20,revision:1})
  const done=await (await send('open',active.version,2,{cell:17})).json()
  assert.equal(done.firstChance,20)
  assert.equal(done.firstQuote,4.374)
  assert.equal(done.score,'218.69')
  const audit=await dashboard(env.DB,{action:'audit',bet:active.game.id})
  assert.equal(await verify(audit.bet,audit.events.at(-1).detail),true)
  db.exec("UPDATE winvex_v2 SET data=json_set(data,'$.score',10000000001) WHERE uid=42")
  await ratesPanel(env.DB,{...config,enabled:false,revision:2})
  let large=await (await send('view')).json()
  for(const mines of [12,1]){
    const wager=large.score
    const initial=BigInt(JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data).score)
    const cmd={...start,stake:wager,commit:large.commit,mines}
    large=await (await send('mines',large.version,2,cmd)).json()
    assert.equal(large.score,'0',large.error)
    const {game}=JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data)
    for(let cell=0;cell<25;cell++)if(!game.bombs.includes(cell)){
      large=await (await send('open',large.version,2,{cell})).json()
    }
    const exact=initial*(8685n*(mines===12?5200300n:25n)+315n)/10000n
    assert.equal(large.lastRound.payout,exact.toString())
    assert.equal(large.score,formatFC(exact))
    const log=await dashboard(env.DB,{action:'audit',bet:game.id})
    assert.equal(await verify(log.bet,log.events.at(-1).detail),true)
    assert.equal((await (await send('cash',large.version)).json()).score,large.score)
  }
  await t.test('number verifies choice, balance, receipt and replay',async()=>{
    db.exec("UPDATE winvex_v2 SET data=json_set(data,'$.score',12000000) WHERE uid=42")
    const live=await (await send('view')).json()
    await riskPanel(env.DB,{action:'setRisk',revision:2,reserve:'10',crash:rule,mines:rule,quick:rule})
    const bet={gameVersion:'lake90',stake:'1',test:false,side:'high',step:50,commit:live.commit,client:'test-client-123',limitRevision:3}
    const spin=async()=> (await send('number',live.version,2,bet)).json()
    const response=await spin()
    assert.equal(response.error,undefined)
    const r=response.lastRound
    assert.equal(r.kind,'number')
    assert.equal(r.cut,Math.round(8685e6/11685))
    assert.equal(r.payout,r.value>=1000000-r.cut?1200000:r.rescued?1050000:0)
    assert.equal(response.score,formatFC(11000000+r.payout))
    assert.ok((await spin()).error)
    const log=await dashboard(env.DB,{action:'audit',bet:r.id})
    assert.equal(await verify(log.bet,log.events.at(-1).detail),true)
    const bonus={...bet,bonus:true,prizeAt:100,prizePeriod:'day',commit:response.commit}
    const bonusSpin=async()=> (await send('number',response.version,2,bonus)).json()
    assert.ok((await bonusSpin()).error)
    db.exec(`UPDATE winvex_v2 SET data=json_set(data,'$.prizes',json('[{"at":100,"period":"day","amount":2000000,"left":2000000}]')) WHERE uid=42`)
    const played=await bonusSpin()
    assert.equal(played.score,response.score)
    assert.equal(played.prizes[0].left,1000000+played.lastRound.payout)
    assert.equal(db.prepare('SELECT kind FROM winvex_bets WHERE id=?').get(played.lastRound.id).kind,'bonus:number')
    assert.ok((await bonusSpin()).error)
  })
})
import {formatFC,parseMineStake} from './amounts.js'
test('oversized Mines balance stays exact through cashout and cancelled withdrawal',()=>{
  const score='987654321012345678901'
  const s={score,version:1}
  assert.equal(parseMineStake('987654321012345,678901'),score)
  const bad={}
  play(s,{action:'mines',stake:'987654321012345.678902',mines:5,version:1},1,bad)
  assert.ok(bad.error)
  assert.equal(s.score,score)
  play(s,{action:'mines',stake:formatFC(score),mines:5,version:1},1,{rand:()=>0})
  play(s,{action:'open',cell:20,version:s.version},2)
  play(s,{action:'cash',version:s.version},3)
  const after=String(BigInt(score)*3n/4n)
  assert.equal(s.score,after)
  assert.equal(reserve(s,{action:'withdraw',amount:123,version:s.version}),undefined)
  assert.equal(s.score,String(BigInt(after)-123000000n))
  assert.equal(reserve(s,{action:'cancelWithdrawal',id:s.pending.id,version:s.version}),undefined)
  assert.equal(s.score,after)
})
test('direct first pick odds and quoted RTP match for all mine counts',()=>{
  for(const chance of [20,35,80,100])for(let mines=1;mines<=24;mines++){
    let hits=0
    for(let roll=0;roll<100;roll++){
      let calls=0
      const s={version:0,score:1000000}
      play(s,{action:'mines',version:0,mines,stake:'1'},0,{firstChance:chance,rand:n=>calls++===0?roll:0},{mines:80})
      play(s,{action:'open',version:1,cell:13},1)
      if(s.lastRound?.lost)hits++
    }
    assert.equal(hits,100-chance)
    let prob=chance/100
    for(let step=1;step<=25-mines;step++){
      if(step>1)prob*=(26-mines-step)/(26-step)
      const q=mineQuote(25,mines,step,80,1000000,chance)
      assert.ok(Math.abs(prob*q.payout-800000)<1.001)
    }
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
import {play,parseStake,multiplier} from './games.js'
import {dashboard,save} from './management.js'
test('stake precision, all mine counts, automatic payout, hidden tiles and replay',()=>{
  for(const invalid of ['1e5','0','-1','0.0000001','Infinity',null])assert.equal(parseStake(invalid),0)
  assert.equal(parseStake('1,234567'),1234567)
  for(let mines=1;mines<=24;mines++){
    const s={version:0,score:1250000}
    const start={action:'mines',stake:'1.25',mines,version:0}
    const view=play(s,start,100)
    assert.equal(view.size,25)
    assert.equal(view.bombs,undefined)
    assert.equal(new Set(s.game.bombs).size,mines)
    assert.equal(s.score,0)
    for(let i=0;i<25&&s.game;i++){
      if(!s.game.bombs.includes(i))play(s,{action:'open',cell:i,version:s.version},101)
    }
    assert.equal(s.game,null)
    assert.equal(s.score,12500*multiplier(25,mines,25-mines))
    play(s,start,102)
    assert.equal(s.game,null)
  }
})
test('crash uses server time, legacy minefield can finish and banned players cannot start',()=>{
  const s={game:{kind:'crash',limit:150,start:1000,opened:[],stake:2500000},score:0,version:1}
  assert.equal(play(s,{action:'view'},5900).x,149)
  play(s,{action:'cash',version:1},6000)
  assert.equal(s.score,0)
  s.game={kind:'mines',start:6000,bombs:[1,2,3],opened:[]}
  assert.equal(play(s,{action:'open',cell:0,version:2},6100).size,16)
  play(s,{action:'cash',version:3},6200)
  assert.equal(s.score,11900000)
  s.banned=true
  for(const action of ['mines','crash']){
    const event={}
    play(s,{action,stake:'2',mines:5,version:s.version},6300,event)
    assert.ok(event.error)
    assert.equal(s.score,11900000)
  }
})
test('admin search, pagination, bans and atomic bet log',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>qs.map(q=>q.run())}
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const data=JSON.stringify({version:0,username:'FoxPlayer',score:15000000,total:15000000,receipts:[]})
  db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(42,data)
  for(let i=1;i<=20;i++)db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(i,'{}')
  assert.ok((await dashboard(d1,{},1)).more)
  assert.equal((await dashboard(d1,{offset:20},1)).rows[0].uid,42)
  assert.equal((await dashboard(d1,{search:'@foxpl'},1)).rows[0].score,15000000)
  assert.ok((await dashboard(d1,{action:'ban',target:1,banned:true},1)).error)
  const ban=banned=>dashboard(d1,{action:'ban',target:42,banned,search:'42'},1)
  assert.equal((await ban(true)).rows[0].banned,1)
  assert.equal((await ban(false)).rows[0].banned,0)
  const read=()=>db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get()
  await setupRates(d1)
  const row=read(),s=JSON.parse(row.data),event={}
  play(s,{action:'mines',version:0,stake:'2.75',mines:4},100,event,{mines:90})
  assert.ok(await save(d1,42,row,s,event))
  assert.ok(!await save(d1,42,row,s,event))
  const next=read(),result={}
  play(s,{action:'open',version:1,cell:s.game.bombs[0]},101,result)
  assert.ok(await save(d1,42,next,s,result))
  const {rows}=await dashboard(d1,{section:'bets',search:'@foxplayer'},1)
  assert.equal(rows.length,1)
  assert.equal(rows[0].stake,2750000)
  assert.equal(rows[0].payout,0)
  const set=(kind,choice)=>dashboard(d1,{action:'scenario',target:42,kind,choice,search:'42'},1)
  assert.ok((await set('crash','bomb')).error)
  await set('crash','200')
  const updated=await set('mines','safe')
  assert.equal(updated.rows[0].mineMode,'safe')
  assert.equal(updated.rows[0].crashMode,'200')
  await set('mines','normal')
  const grant={action:'grantTest',target:42,amount:'100.50',revision:0,search:'42'}
  const user=(await dashboard(d1,grant,1)).rows[0]
  assert.equal(user.testScore,100500000)
  assert.equal(user.score,12250000)
  assert.ok((await dashboard(d1,grant,1)).error)
  const before=read(),player=JSON.parse(before.data),ev={}
  play(player,{action:'mines',test:true,version:player.version,stake:'50',mines:4},200,ev,{mines:90})
  assert.ok(await save(d1,42,before,player,ev))
  assert.equal((await dashboard(d1,{section:'bets'},1)).rows[0].kind,'test:mines')
  assert.ok((await dashboard(d1,{...grant,revision:1},1)).error)
  assert.equal(player.score,12250000)
  assert.equal(player.practice.score,50500000)
})
test('test funds never enter the real wallet, including after client mode changes',()=>{
  const s={version:0,score:2000000,total:2000000,practice:{score:100000000}}
  const g=play(s,{version:0,action:'mines',stake:'100',mines:24,test:true},0)
  assert.equal(g.test,true)
  const safe=Array.from({length:25},(_,i)=>i).find(i=>!s.practice.game.bombs.includes(i))
  play(s,{version:1,action:'open',cell:safe,test:false},1)
  assert.equal(s.practice.score,1500000000)
  assert.equal(s.score,2000000)
  assert.equal(s.total,2000000)
  assert.ok(reserve(s,{action:'withdraw',amount:3,version:s.version,test:true}))
  s.practice.game={kind:'crash',start:0,opened:[],stake:1000000,limit:300}
  play(s,{version:s.version,action:'cash',test:false},5000)
  assert.equal(s.practice.score,1501500000)
  assert.equal(s.score,2000000)
  s.game={kind:'crash',start:0,opened:[],stake:1000000,limit:300}
  play(s,{version:s.version,action:'cash',test:true},5000)
  assert.equal(s.score,3500000)
  assert.equal(s.practice.score,1501500000)
  const event={}
  play(s,{version:s.version,action:'crash',stake:4,test:false},6000,event)
  assert.ok(event.error)
})
test('visible presets are independent, one-shot and restricted to practice',()=>{
  for(const choice of ['safe','bomb']){
    const s={score:10000000,version:0,practice:{score:10000000,scenarios:{mines:choice,crash:'200'}}}
    const cmd={action:'mines',version:0,test:true,stake:'1',mines:24}
    const error={}
    play(s,cmd,0,error)
    assert.ok(error.error)
    assert.equal(s.practice.score,10000000)
    const g=play(s,{...cmd,scenario:choice},0)
    assert.equal(g.scenario,choice)
    assert.equal(s.practice.scenarios.mines,undefined)
    const bombs=s.practice.game.bombs
    const cell=choice==='safe'?bombs[0]:Array.from({length:25},(_,i)=>i).find(i=>!bombs.includes(i))
    play(s,{action:'open',cell,version:1},1)
    assert.equal(s.lastRound.lost,choice==='bomb')
    const crash=play(s,{action:'crash',stake:'1',version:s.version,test:true,scenario:'200'},100)
    assert.equal(crash.scenario,'200')
    assert.equal(s.practice.scenarios.crash,undefined)
    assert.equal(play(s,{action:'view'},10099).x,199)
    assert.equal(play(s,{action:'view'},10100),null)
    assert.equal(s.score,10000000)
    s.practice.scenarios.mines=choice
    const real=play(s,{...cmd,version:s.version,test:false,scenario:choice},11000)
    assert.equal(real.scenario,undefined)
    assert.equal(s.game.scenario,undefined)
    assert.equal(s.practice.scenarios.mines,choice)
  }
})
import {ratesPanel,setupRates} from './rates.js'
import {crashLimit,mineQuote} from './games.js'
test('RTP expectation for all mine layouts and all crash thresholds',()=>{
  for(const rate of [1,40,60,95,100]){
    for(let bombs=1;bombs<=24;bombs++){
      let chance=1
      for(let n=1;n<=25-bombs;n++){
        chance*=(26-bombs-n)/(26-n)
        const q=mineQuote(25,bombs,n,rate,1e6)
        assert.ok(Math.abs(q.payout*chance/1e6-rate/100)<0.00000101)
      }
    }
    for(let x=100;x<=1000;x++){
      const last=Math.floor(rate*1e6/x)
      assert.ok(crashLimit(rate,last)>x)
      if(last<1e6)assert.ok(crashLimit(rate,last+1)<=x)
      assert.ok(Math.abs(x/100*last/1e6-rate/100)<0.0000101)
    }
  }
})
test('separate global rates, frozen rounds, settings conflicts and real settlement stats',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>qs.map(q=>q.run())}
  const panel=async c=>(await ratesPanel(d1,c||{})).rates
  const luck={action:'setLuck',scope:'first-pick',enabled:true,chance:100,revision:0}
  assert.equal((await ratesPanel(d1,{})).luck.enabled,0)
  assert.ok((await ratesPanel(d1,{...luck,scope:undefined})).error)
  assert.ok((await ratesPanel(d1,{...luck,chance:101})).error)
  assert.equal((await ratesPanel(d1,luck)).luck.chance,100)
  assert.ok((await ratesPanel(d1,luck)).error)
  assert.equal((await ratesPanel(d1,{...luck,revision:1,enabled:false})).luck.enabled,0)
  const [crash,mines]=await panel()
  assert.deepEqual([crash.rate,mines.rate],[90,90])
  const update={action:'setRate',kind:'mines',rate:48,revision:mines.id}
  const s={score:1e6,version:0}
  const row={data:JSON.stringify(s)}
  db.prepare('INSERT INTO winvex_v2 VALUES(1,?)').run(row.data)
  const ev={}
  play(s,{action:'mines',mines:24,stake:1,version:0},Date.now(),ev)
  const next=await panel(update)
  assert.deepEqual(next.map(r=>r.rate),[90,48])
  assert.ok((await ratesPanel(d1,update)).error)
  assert.equal(await save(d1,1,row,s,{...ev,start:true}),false)
  assert.equal(db.prepare('SELECT data FROM winvex_v2').get().data,row.data)
  const cell=Array.from({length:25},(_,i)=>i).find(i=>!s.game.bombs.includes(i))
  play(s,{action:'open',cell,version:1},Date.now(),{},{mines:48})
  assert.equal(s.score,15e6)
  const insert=db.prepare('INSERT INTO winvex_bets(id,kind,started,stake,payout) VALUES(?,?,?,?,?)')
  insert.run('a','mines',Date.now(),1e6,500000)
  insert.run('b','test:mines',Date.now(),1e6,1e6)
  insert.run('c','mines',Date.now(),1e6,null)
  const metrics=(await panel())[1]
  assert.equal(metrics.rounds,1)
  assert.equal(metrics.paid,500000)
  const auto={score:0,version:1,game:{kind:'crash',rtp:60,stake:1000000,start:0,limit:1001,opened:[]}}
  play(auto,{action:'view'},95000)
  assert.equal(auto.score,10000000)
  assert.equal(auto.game,null)
})
import {writeTreasury,readTreasury} from './treasury.js'
test('treasury snapshots replace previous balance once, reject foreign and stale updates',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const d1={prepare(sql){
    const q=db.prepare(sql)
    return {first:()=>q.get(),run:()=>q.run(),bind:(...args)=>({run:()=>q.run(...args)})}
  }}
  assert.equal(await readTreasury(d1),null)
  const at=Date.now()-3000
  const base={at,service:'64a9c1b9030d',balance:100,hold:0}
  assert.ok(!await writeTreasury(d1,{...base,service:'other'}))
  assert.ok(await writeTreasury(d1,base))
  const deposit={...base,at:at+1000,balance:150}
  assert.ok(await writeTreasury(d1,deposit))
  assert.ok(await writeTreasury(d1,deposit))
  assert.equal((await readTreasury(d1)).balance,150)
  assert.ok(await writeTreasury(d1,{...base,at:at+2000,balance:125.5,hold:2}))
  assert.ok(!await writeTreasury(d1,deposit))
  assert.equal((await readTreasury(d1)).balance,125.5)
  assert.equal((await readTreasury(d1)).hold,2)
})
import {capacity,setupRisk,riskPanel} from './risk.js'
import {boundedRound} from './games.js'
test('exposure remains visible without blocking bets against missing or insufficient treasury',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>{db.exec('BEGIN IMMEDIATE');try{const out=qs.map(q=>q.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}
  await setupRates(d1)
  await setupRisk(d1)
  const initial={version:0,score:10e6,practice:{score:999e6},pending:{amount:2}}
  const row={data:JSON.stringify(initial)}
  for(const id of [1,2])db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(id,row.data)
  const first=await capacity(d1)
  assert.ok(first.reason)
  assert.equal(first.config.crash.enabled,false)
  const rule={enabled:true,stake:1,payout:3}
  const change={action:'setRisk',revision:1,crash:rule,mines:rule,reserve:10}
  const {risk}=await riskPanel(d1,change)
  assert.equal(risk.revision,2)
  assert.ok((await riskPanel(d1,change)).error)
  const stamp=Date.now()
  const tryBet=async uid=>{
    const s=JSON.parse(row.data)

    const g={id:crypto.randomUUID(),kind:'crash',limit:999,stake:1e6,rtp:90,exposure:3e6,ceiling:300,start:stamp,opened:[]}
    s.game=g
    s.score-=g.stake
    return save(d1,uid,row,s,{round:g,start:true,risk:{revision:2,needed:2e6}})
  }
  assert.equal(await tryBet(1),true)
  await writeTreasury(d1,{at:stamp,service:'64a9c1b9030d',balance:1,hold:1})
  assert.equal(await tryBet(2),true)
  assert.equal(await tryBet(2),false)
  assert.equal(db.prepare('SELECT count(*) n FROM winvex_bets').get().n,2)
  const check=await capacity(d1)
  assert.deepEqual([check.free,check.wallets,check.pending,check.exposure],[-38e6,18e6,4e6,6e6])
  assert.ok(check.reason)
  const paused=await riskPanel(d1,{action:'pauseAll',revision:1,reserve:'',mines:{stake:0}})
  assert.equal(paused.paused,true)
  assert.equal(paused.config.mines.enabled,false)
  assert.equal(paused.config.crash.enabled,false)
  assert.equal(paused.config.crash.stake,1e6)
  assert.equal(paused.config.mines.payout,3e6)
  assert.equal(paused.config.reserve,10e6)
  assert.ok((await riskPanel(d1,{...change,revision:2})).error)
  const again=await riskPanel(d1,{action:'pauseAll'})
  assert.deepEqual(again.config,paused.config)
  const saved=(await capacity(d1)).config
  assert.deepEqual(saved,paused.config)
  assert.equal(JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=1').get().data).game.stake,1e6)
})
test('early cashout boundaries, per-game pause, stale revision and isolated test mode',()=>{
  const limits={revision:3,crash:{enabled:true,stake:1e6,payout:3e6},mines:{enabled:false,stake:1e6,payout:3e6}}
  const s={version:0,score:5e6,practice:{score:1e6}}
  const c={action:'mines',version:0,mines:3,stake:1,limitRevision:3}
  for(const cmd of [c,{...c,action:'crash',limitRevision:2},{...c,action:'crash',stake:2}]){
    const event={}
    play(s,cmd,0,event,undefined,limits)
    assert.ok(event.error)
    assert.equal(s.score,5e6)
  }
  const testState=structuredClone(s)
  assert.ok(play(testState,{...c,test:true},0,{},undefined,limits).test)
  assert.equal(testState.score,5e6)
  const bounds=boundedRound('crash',1e6,0,60,limits.crash)
  assert.deepEqual(bounds,{ceiling:300,exposure:3000000})
  s.game={...bounds,rtp:60,kind:'crash',limit:301,stake:1e6,opened:[],start:0}
  play(s,{action:'view'},20000)
  assert.equal(s.score,8e6)
  limits.mines.enabled=true
  const game=play(s,{...c,version:s.version},100,{},undefined,limits)
  assert.ok(game.steps>0&&game.steps<22)
  assert.ok(game.exposure<=3e6)
  assert.ok(mineQuote(25,3,game.steps+1,60,1e6).payout>3e6)
  for(let i=0;s.game&&i<25;i++){
    if(!s.game.bombs.includes(i))play(s,{action:'open',cell:i,version:s.version},200)
  }
  assert.equal(s.score,7e6+game.exposure)
})
test('pause button sends independent request even when busy and only confirms success after response',async()=>{
  const code=readFileSync('public/index.html','utf8').split('<script>')[1].split('</script>')[0]
  const nodes={},get=id=>nodes[id]??={classList:{toggle(){},remove(){},add(){}},append(){},replaceChildren(){}}
  const fields={crash:{checked:true},mines:{checked:true}}
  get('riskConfig').elements={namedItem:key=>fields[key]}
  const context=vm.createContext({document:{getElementById:get,addEventListener(){},createElement:()=>({append(){}})},
    window:{},location:{protocol:'file:'},requestAnimationFrame(){},setInterval(){},setTimeout,clearTimeout,AbortController})
  vm.runInContext(code,context)
  vm.runInContext("riskData={revision:1,config:{}};state={};busy=true",context)
  context.fetch=async()=>new Response(null,{status:403})
  await get('pauseAll').onclick()
  assert.match(get('pauseStatus').textContent,/Telegram/)
  assert.equal(fields.mines.checked,true)
  let action
  context.fetch=async(url,opts)=>{
    action=JSON.parse(opts.body).action
    return Response.json({paused:true,revision:7,config:{reserve:10e6,crash:{enabled:false},mines:{enabled:false}}})
  }
  await get('pauseAll').onclick()
  assert.equal(action,'pauseAll')
  assert.equal(fields.mines.checked,false)
  assert.equal(fields.crash.checked,false)
  assert.match(get('pauseStatus').textContent,/Пауза подтверждена/)
})
import {settle} from './auto-payout.mjs'
import {autoOnline,queueTreasuryWithdrawal} from './withdrawals.js'
test('automatic withdrawals: isolated queue, empty treasury, timeout, duplicate, settlement',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const wrap=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:wrap,...wrap()}
  }}
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const read=()=>JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=42').get().data)
  const write=s=>db.prepare('INSERT OR REPLACE INTO winvex_v2 VALUES(42,?)').run(JSON.stringify(s))
  const queue=(op,job,extra)=>processJob(d1,{...job,...extra,auto:true,op,at:Date.now()})
  const start=async()=>{
    const s={version:0,score:12000000,practice:{score:300000000}}
    reserve(s,{action:'withdraw',amount:10,version:0,auto:true})
    write(s)
    return (await queue('autoList')).jobs[0]
  }
  assert.equal(await autoOnline(d1),false)
  const job=await start()
  assert.equal(await autoOnline(d1),true)
  assert.ok((await queueTreasuryWithdrawal(d1,42,{version:0,amount:5})).error)
  for(const uid of [8716738710,6036759969,5902905385]){
    db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(uid,JSON.stringify({version:0,score:0}))
    const request={version:0,amount:250}
    const queued=await queueTreasuryWithdrawal(d1,uid,request)
    assert.ok(queued.treasuryQueued)
    assert.ok((await queueTreasuryWithdrawal(d1,uid,request)).error)
    const pay={...queued.pending,uid}
    await settle(pay,queue,'test',async()=>uid===8716738710?0:250,async j=>{assert.equal(j.uid,uid);return 'test-tx'})
    const after=JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').get(uid).data)
    assert.equal(after.score,0)
    assert.equal(after.withdrawals[0].status,uid===8716738710?'empty':'paid')
  }
  assert.equal((await processJob(d1,{op:'list'})).jobs.length,0)
  let sent=0
  const send=async()=>{sent++;return 'receipt'}
  await settle(job,queue,'test',async()=>9,send)
  assert.equal(sent,0)
  assert.equal(read().score,12000000)
  assert.equal(read().withdrawals[0].status,'empty')
  const j=await start()
  await Promise.all([settle(j,queue,'test',async()=>10,send),settle(j,queue,'test',async()=>10,send)])
  assert.equal(sent,1)
  assert.equal(read().score,2000000)
  assert.equal(read().withdrawals[0].status,'paid')
  assert.equal(read().practice.score,300000000)
  const cancelled=await start()
  const user=read()
  reserve(user,{action:'cancelWithdrawal',id:cancelled.id,version:user.version})
  write(user)
  await settle(cancelled,queue,'test',async()=>99,send)
  assert.equal(sent,1)
  const timeout=await start()
  await assert.rejects(settle(timeout,queue,'test',async()=>11,async()=>{throw Error('timeout')}))
  assert.equal(read().pending.status,'processing')
  assert.equal(read().score,2000000)
  assert.equal((await queue('autoList')).jobs.length,0)
  const retry=read()
  retry.pending.retryAt=0
  write(retry)
  await settle((await queue('autoList')).jobs[0],queue,'test',async()=>0,async r=>{assert.equal(r.id,timeout.id);return 'tx'})
  assert.equal(read().withdrawals[0].tx,'tx')
  assert.equal(read().score,2000000)
})
import {normalizeName} from './profiles.js'
test('player search accepts Telegram names, profile links and numeric IDs',()=>{
  assert.equal(normalizeName(' https://t.me/NewName?x=1 '),'newname')
  assert.equal(normalizeName('@NewName'),'newname')
  assert.equal(normalizeName(' 12345 '),'12345')
})

test('admin access is limited to three numeric Telegram IDs',async()=>{
  const {isAdmin}=await import('./functions/api.js')
  for(const id of [8716738710,6036759969,5902905385])assert.equal(isAdmin(id),true)
  for(const id of [6036759968,'5902905385',undefined,null])assert.equal(isAdmin(id),false)
})

test('first move protection is fixed for real Mines only and expires after one pick',()=>{
  for(const [test,chance] of [[true,100],[false,0],[false,100]]){
    const s={score:5e6,version:0,practice:{score:2e6}}
    const visible=play(s,{action:'mines',version:0,test,stake:'1',mines:3},0,{},undefined,undefined,chance)
    const bank=test?s.practice:s
    const cell=bank.game.bombs[0]
    assert.equal(visible.luck,test?undefined:chance)
    const opened=play(s,{action:'open',cell,version:s.version},100,{},undefined,undefined,0)
    if(test||!chance)assert.equal(opened,null)
    else{
      assert.deepEqual(opened.opened,[cell])
      assert.equal(bank.game.bombs.length,3)
      assert.equal(play(s,{action:'open',cell:bank.game.bombs[0],version:s.version},200),null)
    }
    assert.equal(s.score,test?5e6:4e6)
    assert.equal(s.practice.score,test?1e6:2e6)
  }
})

import {bins,dartX,instantKinds} from './games.js'
import {personalStats} from './management.js'
test('instant games settle once, keep practice isolated and enforce limits',()=>{
  assert.equal(bins.reduce((n,x,i)=>n+x*[1,8,28,56,70,56,28,8,1][i],0),60*256)
  assert.equal(Array.from({length:10000},(_,i)=>dartX(i)).reduce((n,x)=>n+x),60*10000)
  for(const action of instantKinds){
    const s={score:20e6,practice:{score:5e6},version:0}
    const c={version:0,action,stake:'1',route:[0,1],level:2,target:7,chance:50,side:'high',limitRevision:5}
    const limits={revision:5,quick:{enabled:false,stake:1e6,payout:12e6}}
    const run=(args=c)=>{const e={};play(s,args,100,e,undefined,limits);return e}
    assert.ok(run().error)
    limits.quick.enabled=true
    assert.ok(run({...c,limitRevision:3}).error)
    assert.ok(run({...c,stake:'2'}).error)
    if(action==='number')assert.ok(run({...c,chance:0}).error)
    const event=run()
    assert.ok(event.risk.needed>0)
    assert.equal(s.score,19e6+event.payout)
    assert.equal(s.lastRound.kind,action)
    assert.ok(run().error)
    const demo=run({...c,version:1,test:true})
    assert.ok(demo.test)
    assert.equal(s.score,19e6+event.payout)
    assert.equal(s.practice.score,4e6+demo.payout)
  }
})
test('mine layout is disclosed only after losing the round',()=>{
  const s={score:5e6,version:0}
  const g=play(s,{version:0,action:'mines',stake:'1',mines:3},0)
  assert.equal(g.bombs,undefined)
  const cell=s.game.bombs[0]
  play(s,{version:1,action:'open',cell},500)
  assert.equal(s.lastRound.hit,cell)
  assert.equal(s.lastRound.bombs.length,3)
  assert.ok(s.lastRound.bombs.includes(cell))
  assert.equal(s.game,null)
})
test('personal stats exclude practice, open games and other players',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>{db.exec('BEGIN IMMEDIATE');try{const out=qs.map(q=>q.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}
  await setupRates(d1)
  await setupRisk(d1)

  const now=1000000000
  await personalStats(d1,1,now)
  const add=db.prepare('INSERT INTO winvex_bets(id,uid,kind,stake,payout,started) VALUES(?,?,?,100,?,?)')
  add.run('1',1,'plinko',25,now)
  add.run('2',1,'mines',0,0)
  add.run('3',1,'number',120,now)
  add.run('4',1,'test:darts',0,now)
  add.run('5',2,'crash',0,now)
  add.run('6',1,'mines',null,now)
  assert.deepEqual({...await personalStats(d1,1,now)},{rounds:3,week:75,losses:175,net:-155})
})

test('instant round checks limit revision and writes once without a treasury snapshot',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>{db.exec('BEGIN IMMEDIATE');try{const out=qs.map(q=>q.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}
  await setupRates(d1)
  await setupRisk(d1)

  const rule={enabled:true,stake:1,payout:12}
  const {risk}=await riskPanel(d1,{action:'setRisk',revision:1,crash:rule,mines:rule,quick:rule,reserve:10})
  const s={version:0,score:10e6},row={data:JSON.stringify(s)}
  db.prepare('INSERT INTO winvex_v2 VALUES(1,?)').run(row.data)
  const event={}
  play(s,{action:'plinko',stake:'1',version:0,limitRevision:2},Date.now(),event,undefined,{...risk.config,revision:2})
  assert.equal(await save(d1,1,row,s,{...event,risk:{revision:1}}),false)
  assert.ok(await save(d1,1,row,s,event))
  assert.equal(await save(d1,1,row,s,event),false)
  const stats=await personalStats(d1,1,Date.now())
  assert.equal(stats.rounds,1)
  assert.equal(stats.net,s.score-10e6)
  assert.equal((await riskPanel(d1,{action:'pauseAll'})).config.quick.enabled,false)
})

import {practiceCrashMax} from './games.js'
test('large practice crash balance accepts Max at 10x and rejects one extra micro-FC',()=>{
  const score=8798907297598360
  const max=practiceCrashMax(score)
  assert.equal(max,23143550793625)
  assert.equal(practiceCrashMax(1000000),1000000)
  const s={score:42,version:0,practice:{score}}
  const c={action:'crash',test:true,version:0,stake:'23143550.793626'}
  const event={}
  play(s,c,0,event)
  assert.match(event.error,/Краш.*23143550[.]793625/)
  assert.doesNotMatch(event.error,/мин/)
  assert.equal(s.practice.score,score)
  assert.equal(s.version,0)
  // Keep the test round alive through the first tick even on an instant-crash roll.
  play(s,{...c,stake:String(max/1e6),flightId:1},0,{},undefined,undefined,null,{id:1,start:1,stop:1001,rate:60})
  play(s,{action:'view'},90001)
  assert.equal(s.practice.score,score+9*max)
  assert.equal(s.score,42)
})

test('practice Crash Max replaces an excessive stake and enables betting',()=>{
  const nodes={},get=id=>nodes[id]??={classList:{toggle(){}}}
  const ctx=vm.createContext({document:{getElementById:get,addEventListener(){}},window:{},location:{protocol:'file:'},requestAnimationFrame(){},setInterval(){}})
  vm.runInContext(readFileSync('public/index.html','utf8').split('<script>')[1].split('</script>')[0],ctx)
  get('stake').value='8798907297.59836'
  vm.runInContext("testMode=true;state={score:'0',testScore:'8798907297.59836',testCrashMax:23143550.793625};drawOdds()",ctx)
  assert.equal(get('action').disabled,true)
  assert.equal(get('allIn').textContent,'Макс.')
  get('allIn').onclick()
  assert.equal(get('stake').value,'23143550.793625')
  assert.equal(get('action').disabled,false)
})

import {mineOffer} from './risk.js'
test('4 FC, 5 mines at 88%: respect game limits independent of treasury coverage',()=>{
  const rule={enabled:true,stake:1000e6,payout:100000000e6}
  const bank={free:1000e6,config:{mines:rule}}
  const quote=mineOffer(bank,4e6,5,88)
  assert.deepEqual(quote,{steps:20,exposure:187017600000})
  assert.deepEqual(mineOffer({...bank,free:-500e6,reason:'stale'},4e6,5,88),quote)
  assert.ok(mineOffer(bank,4e6,5,88,21).error)
  assert.deepEqual(mineOffer(bank,4e6,5,88,15),{steps:15,exposure:742133333})
  const user={score:450e6,version:0},event={}
  const limits={revision:5,mines:{...rule,payout:quote.exposure}}
  const g=play(user,{action:'mines',version:0,stake:'4',mines:5,limitRevision:5},0,event,{mines:88},limits)
  assert.equal(g.steps,20)
  assert.equal(event.risk.needed,quote.exposure-4e6)
  const safe=Array.from({length:25},(_,i)=>i).filter(i=>!user.game.bombs.includes(i))
  for(const cell of safe.slice(0,20))play(user,{action:'open',cell,version:user.version},100)
  assert.equal(user.game,null)
  assert.equal(user.score,446e6+quote.exposure)
})

test('Mines button waits for a funded preview and sends its step count',async()=>{
  const nodes={},get=id=>nodes[id]??={classList:{toggle(){}}}
  let quote,submitted
  const ctx=vm.createContext({document:{getElementById:get,addEventListener(){}},window:{},location:{protocol:'file:'},requestAnimationFrame(){},setInterval(){},performance,AbortController,clearTimeout,
    setTimeout(fn,ms){if(ms===220)quote=fn},
    fetch:async(url,opts)=>{
      const body=JSON.parse(opts.body)
      assert.equal(body.action,'mineOffer')
      return Response.json({steps:15,exposure:742133333})
    },capture:c=>{submitted=c}})
  vm.runInContext(readFileSync('public/index.html','utf8').split('<script>')[1].split('</script>')[0],ctx)
  get('stake').value='4'
  get('mineChoice').value='5'
  vm.runInContext("mode='mines';page='round';state={score:'450',version:1,terms:{mines:2},limits:{revision:2,mines:{enabled:true,stake:1e9,payout:1e14}}};api=(a,b,c)=>capture(c);drawOdds()",ctx)
  assert.equal(get('action').disabled,true)
  await quote()
  assert.equal(get('action').disabled,false)
  assert.equal(get('riskNotice').textContent,'')
  get('action').onclick()
  assert.equal(submitted.mineSteps,15)
  get('stake').value='5'
  get('stake').oninput()
  assert.equal(get('action').disabled,true)
})

test('Darts: empty target, flight, then a visible tip marker for each scoring zone',()=>{
  const code=readFileSync('public/index.html','utf8').split('<script>')[1].split('</script>')[0]
  const dots=[],labels=[],tips=[]
  const ctx=new Proxy({
    createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),
    beginPath(){this.first=[]},
    lineTo(a,b){if(!this.first.length)this.first=[a,b]},
    fill(){if(this.fillStyle==='#181a23')tips.push(this.first)},
    arc(a,b,r){if(r===2.2)dots.push([a,b])},fillText(s){labels.push(s)}
  },{get:(o,k)=>o[k]??(()=>{})})
  const canvas={getContext:()=>ctx,height:540}
  const render=vm.runInNewContext(code.slice(code.indexOf('function brush('),code.indexOf('async function boot('))+';paint',{ $:()=>canvas })
  render('darts',null,1)
  assert.equal(dots.length,0)
  for(const [radius,angle] of [[0,0],[400,90],[1600,180],[4800,270],[9999,0],[9999,270],[9999,90],[9999,180]]){
    const r={angle,radius,x:dartX(radius)}
    dots.length=0
    tips.length=0
    for(let i=0;i<=18;i++)render('darts',r,.54*i/18)
    assert.equal(tips.length,19)
    assert.ok(tips[0][0]>360)
    for(let i=1;i<tips.length;i++){
      assert.ok(tips[i][0]<tips[i-1][0])
      assert.ok(tips[i][1]>0&&tips[i][1]<270)
    }
    dots.length=0
    render('darts',r,.38)
    assert.equal(dots.length,0)
    render('darts',r,1)
    assert.equal(dots.length,1)
    const [[a,b]]=dots
    assert.ok(Math.abs(a-152)<.01&&Math.abs(b-158)<.01)
    assert.equal(labels.at(-1),r.x/100+'×')
  }
})

import {fundReserve} from './funding.js'
test('owner funding preserves receipts, rejects stale, unauthorized and repeated debits',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const st=db.prepare(sql)
    return {bind:(...a)=>({first:()=>st.get(...a),run:()=>({meta:st.run(...a)})})}
  }}
  const owner=8716738710, receipt={id:'test',time:12}
  db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(owner,JSON.stringify({version:4,score:450e6,receipts:[['430',12,'test']]}))
  const wallet=id=>JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').get(id).data)
  for(const uid of [42,6036759969,5902905385])
    db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(uid,JSON.stringify({score:5e6,version:4,practice:{score:7e6}}))
  assert.ok((await fundReserve(d1,42,1e6,4)).error)
  for(const uid of [6036759969,5902905385]){
    assert.ok((await fundReserve(d1,uid,6e6,4)).error)
    assert.ok((await fundReserve(d1,uid,2e6,4)).ok)
    assert.ok((await fundReserve(d1,uid,2e6,4)).error)
    assert.equal(wallet(uid).score,3e6)
    assert.equal(wallet(uid).practice.score,7e6)
    assert.equal(wallet(uid).funding.length,1)
  }
  assert.equal(wallet(owner).score,450e6)
  assert.equal(wallet(42).score,5e6)
  assert.ok((await fundReserve(d1,owner,430e6,null,{...receipt,time:13})).error)
  assert.ok((await fundReserve(d1,owner,430e6,null,receipt)).ok)
  assert.ok((await fundReserve(d1,owner,430e6,null,receipt)).already)
  assert.ok((await fundReserve(d1,owner,1e6,4)).error)
  assert.ok((await fundReserve(d1,owner,21e6,5)).error)
  assert.ok((await fundReserve(d1,owner,2e6,5)).ok)
  const s=wallet(owner)
  assert.equal(s.score,18e6)
  assert.equal(s.funding.length,2)
  assert.deepEqual(s.receipts,[['430',12,'test']])
})

import {currentFlight,publicFlight,closeExpired} from './flights.js'
import {overview,leaders} from './management.js'
import {boards} from './games.js'
test('all risk boards have 60 percent expected return',()=>{
  for(const board of Object.values(boards))
    assert.equal(board.reduce((sum,x,i)=>sum+x*[1,8,28,56,70,56,28,8,1][i],0),60*256)
})
test('shared crash stop, offline settlement, audit and rankings',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>{db.exec('BEGIN IMMEDIATE');try{const out=qs.map(q=>q.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}
  await setupRates(d1)
  await setupRisk(d1)


  const now=Date.now()
  await personalStats(d1,1,now)
  const flight=await currentFlight(d1,now)
  assert.deepEqual(await currentFlight(d1,now+1),flight)
  flight.stop=127
  assert.equal(publicFlight(flight,now).stop,undefined)
  assert.equal(publicFlight(flight,flight.start+2699).x,126)
  assert.equal(publicFlight(flight,flight.start+2700).phase,'ended')
  for(const uid of [1,2,3]){
    const s={score:0,practice:{score:10e6},version:0}
    const data=JSON.stringify(s),ev={}
    db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(uid,data)
    const c={action:'crash',test:true,version:0,stake:'1',flightId:flight.id,autoX:[null,126,127,null][uid]}
    assert.ok(play(s,c,now,ev,undefined,undefined,null,flight)?.waiting)
    assert.ok(await save(d1,uid,{data},s,ev))
  }
  await closeExpired(d1,flight.start+3000)
  await closeExpired(d1,flight.start+4000)
  for(const {id,uid,payout} of db.prepare('SELECT * FROM winvex_bets').all()){
    assert.equal(payout,uid===1?1260000:0)
    assert.equal((await dashboard(d1,{action:'audit',bet:id},true)).events.length,2)
  }
  assert.equal(db.prepare('SELECT count(*) n FROM round_events').get().n,6)
  db.prepare("INSERT INTO winvex_bets(id,uid,username,kind,stake,payout,started) VALUES('win',1,'tester','plinko',10,20,?)").run(now)
  assert.equal((await overview(d1,1,now)).today.rounds,1)
  assert.deepEqual((await leaders(d1,1,{period:'week'},now)).rows,[{me:true,name:'@tes•••',value:10}])
})

test('real Mines rejects changed protection atomically and records protected moves',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>{db.exec('BEGIN IMMEDIATE');try{const out=qs.map(q=>q.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}
  await setupRates(d1)
  await setupRisk(d1)


  const s={score:10e6,version:0},row={data:JSON.stringify(s)}
  db.prepare('INSERT INTO winvex_v2 VALUES(1,?)').run(row.data)
  const set=chance=>db.prepare('UPDATE real_mines_luck SET enabled=1,chance=? WHERE id=1').run(chance)
  set(100)
  const ev={checkLuck:true}
  play(s,{action:'mines',stake:'1',version:0,mines:5},1,ev,{mines:90},undefined,100)
  set(50)
  assert.equal(await save(d1,1,row,s,ev),false)
  assert.equal(db.prepare('SELECT data FROM winvex_v2').get().data,row.data)
  assert.equal(db.prepare('SELECT count(*) n FROM round_events').get().n,0)
  set(100)
  assert.ok(await save(d1,1,row,s,ev))
  const before={data:JSON.stringify(s)},move={}
  set(0)
  play(s,{action:'open',version:s.version,cell:s.game.bombs[0]},2,move)
  assert.ok(await save(d1,1,before,s,move))
  const log=await dashboard(d1,{action:'audit',bet:s.game.id},true)
  assert.equal(log.events[1].detail.protectedFirst,true)
})

import {beforePlay,logged,report,room,ownRound} from './insights.js'
import {verify,routeOdds,wheel} from './public/proof.js'
test('draw commitments, limits, private history and admin aggregates',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>{db.exec('BEGIN IMMEDIATE');try{const out=qs.map(q=>q.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}
  await setupRates(d1)
  await setupRisk(d1)


  const now=Date.now(),s={score:50e6,version:0,receipts:[['5',now/1000,'test']],withdrawals:[{amount:1,status:'paid',finished:now}],paidArchive:[[now,2]]}
  await beforePlay(s,{action:'view'},now,{})
  db.prepare('INSERT INTO winvex_v2 VALUES(1,?)').run(JSON.stringify(s))
  const rule={enabled:true,stake:1,payout:12}
  const {risk}=await logged(d1,1,{action:'setRisk'},()=>riskPanel(d1,{action:'setRisk',revision:1,crash:rule,mines:rule,quick:rule,reserve:10}))
  for(const action of [...instantKinds,'mines']){
    const row={data:JSON.stringify(s)}
    const c={version:s.version,stake:'1',action,route:[0,1],level:2,target:7,chance:50,side:'low',limitRevision:2,client:'customer-key-123',mines:5}
    const e={at:now}
    assert.ok(await beforePlay(s,c,now,e))
    c.commit=s.nextDraw.hash
    assert.equal(await beforePlay(s,c,now,e),undefined)
    play(s,c,now,e,{mines:90},{...risk.config,revision:2},100)
    assert.ok(await save(d1,1,row,s,e))
    if(action==='mines'){
      for(const op of ['open','cash']){
        if(!s.game)break
        const prior={data:JSON.stringify(s)},ev={at:now}
        play(s,{action:op,version:s.version,cell:s.game.bombs[0]},now,ev)
        assert.ok(await save(d1,1,prior,s,ev))
      }
    }
    const id=s.lastRound.id
    assert.ok((await ownRound(d1,2,id)).error)
    const {bet,events}=await ownRound(d1,1,id)
    const detail=events.at(-1).detail
    assert.equal(detail.proof.hash,c.commit)
    assert.ok(await verify(bet,detail),action)
    assert.equal(await verify({...bet,payout:bet.payout+1},detail),false)
    detail.proof.secret+='x'
    assert.equal(await verify(bet,detail),false)
  }
  const data=await report(d1,7)
  assert.equal(data.games.length,9)
  assert.equal(data.logs[0].status,'ok')
  assert.equal(data.flow[0].credit,5)
  assert.equal(data.flow[0].debit,3)
  assert.deepEqual(data.windows.map(w=>w.rounds),[9,9,9])
  assert.equal(data.daily.rounds,9)
  assert.equal(data.exposure,0)
  const insert=db.prepare('INSERT INTO winvex_bets(id,uid,kind,started,stake,payout) VALUES(?,1,?,?,?,?)')
  for(let i=0;i<1001;i++)insert.run('sample'+i,'mines',now+i+1,100,i<501?0:150)
  insert.run('practice','test:mines',now+1100,10000,50000)
  insert.run('active','mines',now+1200,10000,null)
  const totals=await report(d1,1)
  assert.deepEqual(totals.windows.map(w=>[w.rounds,w.stakes,w.payouts]),[[100,10000,15000],[500,50000,75000],[1000,100000,75000]])
  assert.equal(totals.daily.rounds,1010)
  assert.equal(await beforePlay(s,{action:'personalLimits',version:s.version,stakeLimit:'2',lossLimit:'1'},now,{}),undefined)
  for(const stake of ['3','1.1'])assert.ok(await beforePlay(s,{action:'crash',stake,version:s.version},now,{}))
  const f=await currentFlight(d1,now)
  assert.equal((await room(d1)).id,f.id)
  assert.equal(JSON.stringify(publicFlight(f,now)).includes('secret'),false)
  const proof={...JSON.parse(f.proof),stop:f.stop,rate:f.rate}
  assert.ok(await verify({kind:'crash',payout:0},{proof,outcome:{flightId:f.id,lost:true,x:f.stop}}))
})
test('new game pricing and invalid routes',()=>{
  assert.equal(wheel.reduce((a,b)=>a+b)/wheel.length,60)
  assert.equal(routeOdds('tower',[0,2]),135)
  assert.equal(routeOdds('ladder',[1,0,0,1]),960)
  assert.equal(routeOdds('sweeper',[1,2],2),150)
  assert.equal(routeOdds('sweeper',[1,1],2),0)
  assert.equal(routeOdds('ladder',[2,1]),0)
})

test('signed local API, real wallet simulation, proof, limits, admin log and profile',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  const d1={prepare(sql){
    const stmt=db.prepare(sql)
    const bound=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})})
    return {bind:bound,...bound()}
  },batch:qs=>{db.exec('BEGIN IMMEDIATE');try{const out=qs.map(q=>q.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}
  await setupRates(d1)
  await setupRisk(d1)


  const env={BOT_TOKEN:'offline-fixture',DB:d1}
  const request=async (id,action,data={})=>{
    const user=JSON.stringify({id}),auth_date=String(Math.floor(Date.now()/1000))
    const key=createHmac('sha256','WebAppData').update(env.BOT_TOKEN).digest()
    const hash=createHmac('sha256',key).update('auth_date='+auth_date+'\nuser='+user).digest('hex')
    const auth=new URLSearchParams({auth_date,user,hash}).toString()
    const response=await onRequestPost({env,request:new Request('https://local.invalid/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({auth,action,...data})})})
    assert.equal(response.status,200,action)
    return response.json()
  }
  const owner=8716738710
  const rule={enabled:true,stake:10,payout:120}
  const config=await request(owner,'setRisk',{revision:1,crash:rule,mines:rule,quick:rule,reserve:10})
  for(const id of [8716738710,6036759969,5902905385]){
    const access=await request(id,'risk')
    assert.ok(access.risk)
  }
  const initial=await request(22,'view')
  assert.equal(initial.admin,false)
  assert.equal(initial.testScore,undefined)
  assert.equal(initial.uid,22)
  await request(23,'view')
  for(const [revision,id] of [8716738710,6036759969,5902905385].entries()){
    const args={target:23,amount:'15.5',revision}
    const result=await request(id,'grantBonus',args)
    assert.equal(result.error,undefined)
    assert.ok((await request(id,'grantBonus',args)).error)
  }
  const recipient=await request(23,'view')
  assert.deepEqual(recipient.prizes.map(p=>p.left),[500e6,155e5,155e5,155e5])
  assert.equal(Number(recipient.score),0)
  assert.deepEqual(initial.prizes,[{period:'gift',at:initial.joined,amount:500e6,left:500e6}])
  assert.equal(Number(initial.score),0)
  assert.deepEqual((await request(22,'view')).prizes,initial.prizes)
  db.exec("UPDATE winvex_v2 SET data=json_remove(data,'$.prizes') WHERE uid=22")
  assert.deepEqual((await request(22,'view')).prizes,[])
  db.exec("UPDATE winvex_v2 SET data=json_set(data,'$.score',10000000) WHERE uid=22")
  const limit=await request(22,'personalLimits',{version:initial.version,stakeLimit:'1',lossLimit:'3'})
  const input={version:limit.version,client:'local-round-123',commit:limit.commit,limitRevision:config.risk.revision}
  assert.ok((await request(22,'wheel',{...input,stake:'2'})).error)
  // Simulate a paid round recorded before retirement.
  const row=db.prepare('SELECT data FROM winvex_v2 WHERE uid=22').get()
  const s=JSON.parse(row.data),ev={},now=Date.now()
  const c={...input,action:'wheel',stake:'1'}
  assert.equal(await beforePlay(s,c,now,ev),undefined)
  play(s,c,now,ev)
  assert.ok(await save(d1,22,row,s,ev))
  const played=await request(22,'view')
  assert.equal(played.lastRound.kind,'wheel')
  assert.notEqual(played.commit,limit.commit)
  const log=await request(22,'myRound',{bet:played.lastRound.id})
  assert.ok(await verify(log.bet,log.events.at(-1).detail))
  assert.ok((await request(23,'myRound',{bet:played.lastRound.id})).error)
  assert.equal((await request(22,'personal')).history.length,1)
  assert.equal((await request(22,'historyPage',{offset:1})).history.length,0)
  assert.equal((await request(owner,'analytics',{days:1})).games.length,1)
  const previous=db.prepare('SELECT data FROM winvex_v2 WHERE uid=22').get()
  const existing=JSON.parse(previous.data),start={}
  play(existing,{action:'mines',mines:5,stake:'1',version:existing.version},now,start,{mines:90})
  assert.ok(await save(d1,22,previous,existing,start))
  const safe=Array.from({length:25},(_,i)=>i).find(i=>!existing.game.bombs.includes(i))
  const active=await request(22,'open',{cell:safe,version:existing.version})
  assert.equal(active.game.opened.length,1)
  const done=await request(22,'cash',{version:active.version})
  assert.equal(done.game,null)
  assert.equal(Number(done.score),Number(active.score)+active.game.payout)
  assert.ok((await request(22,'mines',{version:done.version})).error)
  await t.test('Огонёк: shared boarding, cash, auto and duplicate protection',async()=>{
    const f=await request(23,'flight',{history:true})
    assert.equal(f.phase,'boarding')
    assert.equal(f.stop,undefined)
    assert.equal((await request(24,'flight')).id,f.id)
    db.prepare('UPDATE crash_flights SET stop=250 WHERE id=?').run(f.id)
    for(const uid of [23,24,25]){
      const user=await request(uid,'view')
      db.prepare("UPDATE winvex_v2 SET data=json_set(data,'$.score',10000000) WHERE uid=?").run(uid)
      const bet={gameVersion:'ember1',test:false,flightId:f.id,stake:'1',version:user.version,
        autoX:uid===23?150:null,limitRevision:user.limits.revision,termsId:user.terms.crash}
      assert.ok((await request(uid,'crash',{...bet,flightId:f.id-1})).error)
      const placed=await request(uid,'crash',bet)
      assert.equal(placed.score,'9',JSON.stringify(placed))
      assert.equal(placed.game.waiting,true)
      assert.ok((await request(uid,'crash',bet)).error)
      db.prepare("UPDATE winvex_v2 SET data=json_set(data,'$.game.start',?) WHERE uid=?").run(Date.now()-(uid===25?15500:6200),uid)
      const res=await request(uid,uid===24?'cash':'view',{version:placed.version,roundId:placed.game.id})
      assert.equal(res.game,null)
      if(uid===24)assert.ok(+res.score>=10.62&&+res.score<11)
      else assert.equal(res.score,uid===23?'10.5':res.lastRound.rescued?'10.05':'9')
      assert.equal((await request(uid,'view')).score,res.score)
    }
  })
})

test('dice pays exactly the selected sum across all 396 outcomes, with 60% average return',()=>{
  assert.equal(instantKinds.includes('ladder'),false)
  for(let target=2;target<=12;target++){
    let paid=0,wins=0
    for(let a=1;a<=6;a++)for(let b=1;b<=6;b++){
      const s={score:1e6,version:0},roll=[a,b],ev={rand:n=>{assert.equal(n,6);return roll.shift()-1}}
      play(s,{action:'dice',target,stake:'1',version:0},1,ev)
      assert.deepEqual(s.lastRound.dice,[a,b])
      assert.equal(ev.payout>0,target===a+b)
      assert.equal(s.score,ev.payout)
      paid+=ev.payout
      if(ev.payout)wins++
    }
    assert.equal(wins,6-Math.abs(7-target))
    assert.equal(paid,21600000)
  }
  for(const target of [1,13,2.5,'7',null]){
    const s={score:1e6,version:0},ev={}
    play(s,{action:'dice',target,stake:'1',version:0},1,ev)
    assert.ok(ev.error)
    assert.equal(s.score,1e6)
  }
})

import {aurora,auroraLines,digest,generator} from './public/proof.js'
test('Aurora pays one longest matching line, including both chevrons',()=>{
  for(const rows of auroraLines)for(const n of [3,4,5]){
    const cells=Array.from({length:15},(_,i)=>1+Math.floor(i/3)%3)
    for(let i=0;i<n;i++)cells[3*i+rows[i]]=0
    const draw=[0,...cells]
    const r=aurora(()=>draw.shift())
    assert.equal(r.spins.length,1)
    assert.equal(r.spins[0].count,n)
    assert.equal(r.x,[0,0,0,150,200,350][n])
  }
  assert.equal(aurora(()=>0).x,350)
  for(let lights=0;lights<16;lights++){
    let i=0
    const result=aurora(n=>n===16?lights:Math.floor(i++/3)%4)
    assert.equal(result.spins.length,lights===15?3:1)
    assert.equal(result.x,lights===15?100:0)
  }
})
test('Aurora bonus is one debit, bounded, replay-safe, verifiable and retained on reload',async()=>{
  const state={version:0,score:1e6}
  const request={version:0,action:'aurora',stake:'1',limitRevision:1,lights:15,x:99999}
  const limits={revision:1,quick:{enabled:true,stake:1e6,payout:11499999}}
  const fail={}
  play(state,request,1,fail,undefined,limits)
  assert.ok(fail.error)
  assert.equal(state.score,1e6)
  limits.quick.payout++
  const ev={rand:n=>n===16?15:0}
  play(state,request,2,ev,undefined,limits)
  assert.equal(ev.payout,11500000)
  assert.equal(state.score,11500000)
  assert.equal(state.version,1)
  const copy=JSON.parse(JSON.stringify(state))
  play(copy,{action:'view'},3)
  play(copy,request,4,{},undefined,limits)
  assert.deepEqual(copy,state)
  const secret='0'.repeat(64)
  const proof={secret,hash:await digest(secret),kind:'aurora',client:'bonus-test-39'}
  const result=aurora(await generator(proof))
  assert.equal(result.spins.length,3)
  const bet={kind:'aurora',stake:1e6,payout:result.x*10000}
  assert.ok(await verify(bet,{proof,outcome:result}))
  result.spins[2].grid[0]^=1
  assert.equal(await verify(bet,{proof,outcome:result}),false)
})

test('Aurora bonus modes settle one custom stake, enforce caps and verify the entire series',async()=>{
  for(const [slot,length,peak] of [['bonus',3,480],['plus',5,780]]){
    const request={action:'aurora',slot,version:0,stake:'2,75',limitRevision:4}
    const maxPay=27500*peak
    const limits={revision:4,quick:{enabled:true,stake:3e6,payout:maxPay-1}}
    const s={version:0,score:5e6}
    const rejected={}
    play(s,request,0,rejected,undefined,limits)
    assert.ok(rejected.error)
    assert.equal(s.score,5e6)
    limits.quick.payout++
    play(s,request,1,{rand:()=>0},undefined,limits)
    assert.equal(s.lastRound.spins.length,length)
    assert.equal(s.lastRound.spins.at(-1).win,slot==='plus'?260:160)
    assert.equal(s.lastRound.payout,maxPay)
    assert.equal(s.score,2250000+maxPay)
    const copy=JSON.parse(JSON.stringify(s))
    play(s,request,2,{},undefined,limits)
    assert.deepEqual(s,copy)
    const secret='a'.repeat(64)
    const proof={secret,hash:await digest(secret),kind:'aurora',client:'bonus-mode-test'}
    const outcome=aurora(await generator(proof),slot)
    const bet={kind:'aurora',stake:2750000,payout:27500*outcome.x}
    assert.ok(await verify(bet,{proof,outcome}))
    outcome.spins.at(-1).win++
    assert.equal(await verify(bet,{proof,outcome}),false)
  }
  const s={score:5e6,version:0},ev={}
  play(s,{action:'aurora',version:0,slot:'invalid',stake:'1'},1,ev)
  assert.ok(ev.error)
  assert.equal(s.score,5e6)
})
test('slot allows typed decimal stakes during animation and submits selected mode only after it ends',()=>{
  const nodes={},get=id=>nodes[id]??={dataset:{},classList:{toggle(){}},setAttribute(){},value:''}
  const ctx=vm.createContext({document:{getElementById:get,addEventListener(){}},window:{},location:{protocol:'file:'},requestAnimationFrame(){},setInterval(){},performance})
  const run=js=>vm.runInContext(js,ctx)
  run(readFileSync('public/index.html','utf8').split('<script>')[1].split('</script>')[0])
  run("state={score:'50',payments:[],limits:{quick:{enabled:true,stake:10e6,payout:100e6}}};page='round';mode='aurora';slotMode='plus';animating=true;draw()")
  assert.equal(get('stake').disabled,false)
  get('stake').value='2,75'
  get('stake').oninput()
  assert.equal(get('action').disabled,true)
  run("animating=false;draw();let sentBet;api=(mode,cell,extra)=>sentBet=extra")
  assert.equal(get('action').disabled,false)
  get('action').onclick()
  assert.equal(run("sentBet.stake"),'2,75')
  assert.equal(run("sentBet.slot"),'plus')
  get('stake').value='12.5'
  get('stake').oninput()
  assert.equal(get('action').disabled,true)
  assert.match(get('riskNotice').textContent,/10 FC/)
})

import {openRelay} from './relay.mjs'
import {EventEmitter} from 'node:events'
test('relay keeps only a verified TLS socket when one Cloudflare address stalls',async()=>{
  const sockets=[]
  const resolve=async()=>[{address:'192.0.2.1'},{address:'192.0.2.2'}]
  const dial=options=>{
    assert.equal(options.servername,'winvex.pages.dev')
    assert.equal(options.rejectUnauthorized,true)
    const s=new EventEmitter()
    s.destroy=()=>s.closed=true
    s.setTimeout=()=>{}
    s.authorized=true
    sockets.push(s)
    if(options.host.endsWith('.2'))queueMicrotask(()=>s.emit('secureConnect'))
    return s
  }
  const result=await openRelay(resolve,dial)
  assert.equal(result,sockets[1])
  assert.ok(sockets[0].closed)
  assert.ok(!result.closed)
  await assert.rejects(openRelay(resolve,options=>{
    const s=dial(options)
    s.authorized=false
    queueMicrotask(()=>s.emit('secureConnect'))
    return s
  }))
  assert.ok(sockets.slice(2).every(s=>s.closed))
})

test('Telegram identity and staff permissions are enforced before storage',async()=>{
  const token='offline-authorization-fixture'
  const now=Math.floor(Date.now()/1000)
  function signed(id,auth_date=now){
    const user=JSON.stringify({id})
    const key=createHmac('sha256','WebAppData').update(token).digest()
    const hash=createHmac('sha256',key).update('auth_date='+auth_date+'\nuser='+user).digest('hex')
    return new URLSearchParams({auth_date,user,hash}).toString()
  }
  let touched=false
  const env={BOT_TOKEN:token,DB:{prepare(){touched=true;throw Error('unexpected storage access')}}}
  const request=body=>onRequestPost({env,request:new Request('https://local.invalid/api',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  })})
  const auth=signed(42),owner=8716738710
  const denied=async body=>{
    const res=await request(body)
    assert.equal(res.status,403,body.action)
    assert.equal(touched,false)
  }
  for(const action of ['analytics','admin','audit','ban','grantBonus','grantTest','scenario','rates','setRate','setLuck','treasury','risk','setRisk','pauseAll','fundReserve']){
    await denied({action,auth})
    await denied({action})
    await denied({action,auth,uid:owner,admin:true})
  }
  for(const extra of [{admin:true},{uid:owner},{isAdmin:true},{role:'admin'},{user:{id:owner}},{test:true},{demo:true}]){
    await denied({action:'view',auth,...extra})
  }
  const changed=new URLSearchParams(auth)
  changed.set('user',JSON.stringify({id:owner}))
  for(const bad of [null,'',{},changed.toString(),signed(owner,now-3601),signed(owner,now+120),signed(String(owner)),signed(owner)+'&user=x',signed(0)]){
    await denied({action:'admin',auth:bad})
  }
  await denied({action:'unknown',auth})
  await denied({action:'unknown',auth:signed(owner)})
})
test('Cloud sync accepts deposits once, blocks withdrawals and only marks complete batches',{skip:!process.env.SIGN_TEST},async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
  db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(42,JSON.stringify({score:0,total:0,receipts:[],joined:1}))
  const env={DB:{prepare(sql){
    const stmt=db.prepare(sql)
    return {bind(...args){return {first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})}},run:()=>stmt.run()}
  }}}
  const send=async payload=>{
    const body=JSON.stringify({at:Date.now(),...payload})
    const signature=sign('sha256',Buffer.from(body),{key:readFileSync('../winvex-actions.pem'),dsaEncoding:'ieee-p1363'}).toString('base64')
    return reconcile({env,request:new Request('https://example.org/reconcile',{method:'POST',headers:{'X-Winvex-Sync':'actions','X-Receipt-Signature':signature},body})})
  }
  assert.equal((await send({purpose:'withdrawal'})).status,403)
  const batch={purpose:'deposits',records:[{user_id:42,service_id:'64a9c1b9030d',unique_id:'synthetic',side:'to_service',sum:10,created_at:new Date().toISOString()}]}
  assert.equal((await (await send(batch)).json()).credited,1)
  assert.equal(db.prepare('SELECT count(*) n FROM winvex_sync').get().n,0)
  assert.equal((await (await send({...batch,complete:true})).json()).credited,0)
  assert.equal(db.prepare('SELECT id FROM winvex_sync').get().id,2)
  assert.equal((await (await send({...batch,source:'worker',complete:true})).json()).credited,0)
  assert.ok(db.prepare('SELECT stamp FROM winvex_sync WHERE id=3').get().stamp)
  assert.equal(JSON.parse(db.prepare('SELECT data FROM winvex_v2').get().data).score,10000000)
})

test('Worker schedules two signed reconciliation cycles 30 seconds apart',async t=>{
  const {default:worker}=await import('./worker.mjs')
  const {generateKeyPairSync}=await import('node:crypto')
  const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
  const WINVEX_SYNC_KEY=privateKey.export({type:'pkcs8',format:'pem'})
  const calls=[],batches=[],ops=[],sent=[]
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{calls.push(ms);fn()})
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(opts.redirect,'manual')
    if(url.endsWith('/info'))return Response.json({status:'ok',data:{service_id:'64a9c1b9030d',owner_id:8716738710,balance:10,in_hold:0}})
    if(url.includes('/history?'))return Response.json({status:'ok',data:[]})
    if(url.endsWith('/transfer')){
      sent.push(JSON.parse(opts.body))
      return Response.json({status:'ok',data:{user_id:42,sum:3,unique_id:'mock-tx'}})
    }
    assert.equal(url,'https://winvex.pages.dev/reconcile')
    assert.ok(opts.headers['X-Receipt-Signature'])
    const body=JSON.parse(opts.body)
    assert.equal(body.source,'worker')
    if(body.purpose==='withdrawal'){
      assert.equal(opts.headers['X-Winvex-Sync'],'payout')
      ops.push(body.op)
      if(body.op==='autoList')return Response.json({jobs:[{id:'fixture',auto:true,status:'queued',at:Date.now(),uid:42,amount:3}]})
      if(body.op==='autoClaim')return Response.json({ok:ops.filter(op=>op==='autoClaim').length===1,attempt:1})
      assert.equal(body.tx,'mock-tx')
      return Response.json({ok:true})
    }
    batches.push(body.purpose)
    return Response.json({saved:true,credited:0})
  })
  await worker.scheduled({},{WINVEX_SYNC_KEY,AUTO_KEY:WINVEX_SYNC_KEY,FOXCOIN_KEY:'fixture'})
  assert.deepEqual(sent,[{user_id:42,sum:3,idempotency_key:'winvex-fixture'}])
  assert.equal(ops.filter(op=>op==='paid').length,1)
  assert.equal(ops.filter(op=>op==='autoList').length,2)
  assert.deepEqual(calls,[30000])
  assert.deepEqual(batches.sort(),['deposits','deposits','treasury','treasury','workerReport','workerReport'])
})

