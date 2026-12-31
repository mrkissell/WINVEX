import {pier} from '../pier.js'
import {express} from '../express.js'
import {polar} from '../polar.js'
import {cabin} from '../cabin.js'
import {secondChance} from '../public/proof.js'
import {formatFC} from '../amounts.js'
import {league,photo} from '../league.js'
import {logged,report,ownRound,beforePlay} from '../insights.js'
import {currentFlight,publicFlight} from '../flights.js'
import {fundReserve} from '../funding.js'
import {setupRisk,riskPanel,clientLimits} from '../risk.js'
import {readTreasury} from '../treasury.js'
import {setupRates,ratesPanel} from '../rates.js'
import {instantKinds,boards,play,practiceCrashMax,parseStake,mineQuote} from '../games.js'
import {dashboard,save,overview,leaders,betAmounts} from '../management.js'
import {reserve,autoOnline,queueTreasuryWithdrawal} from '../withdrawals.js'
import {applyReceipt} from '../receipts.js'
import {OWNER,isAdmin} from '../admins.js'
export {isAdmin}
const SERVICE='64a9c1b9030d', UNIT=1000000
const bytes=s=>new TextEncoder().encode(s)
async function key(secret,usage){
  return crypto.subtle.importKey('raw',secret,{name:'HMAC',hash:'SHA-256'},false,[usage])
}
// Only signed Telegram launch data identifies the caller. Never accept a client role.
const staffActions=new Set(['polar','analytics','admin','audit','ban','grantBonus','grantTest','scenario','rates','setRate','setLuck','treasury','risk','setRisk','pauseAll','withdrawTreasury','fundReserve'])
const playerActions=new Set(['pier','express','pass','passStep','cabin','league','playerCard','number','view','sync','historyPage','myRound','room','presence','personal','personalLimits','leaders','flight','mines','open','cash','crash','withdraw','cancelWithdrawal'])
const identityFields=['uid','user','user_id','userId','telegramId','telegram_id','admin','isAdmin','role','roles','owner','isOwner','demo','initDataUnsafe']
export async function identify(auth,token){
  if(typeof auth!=='string'||!auth||typeof token!=='string'||!token.trim())return
  const p=new URLSearchParams(auth), hash=p.get('hash')
  if(!token||!hash||!/^[0-9a-f]{64}$/.test(hash)||new Set(p.keys()).size!==p.size)return
  if(!/^\d{1,12}$/.test(p.get('auth_date'))||!p.has('user'))return
  for(const [name,value] of p){
    if(!/^[A-Za-z0-9_]+$/.test(name)||/[\r\n\0]/.test(value))return
  }
  p.delete('hash')
  p.sort()
  const secret=await crypto.subtle.sign('HMAC',await key(bytes('WebAppData'),'sign'),bytes(token))
  const valid=await crypto.subtle.verify('HMAC',await key(secret,'verify'),
    Uint8Array.from(hash.match(/../g),x=>parseInt(x,16)),bytes([...p].map(([k,v])=>k+'='+v).join('\n')))
  const age=Date.now()/1000-Number(p.get('auth_date'))
  if(!valid||age< -30||age>3600)return
  try{
    const id=JSON.parse(p.get('user'))?.id
    if(Number.isSafeInteger(id)&&id>0)return id
  }catch{return}
}
async function sync(uid,s,token){
  let offset=0

  for(let page=0;page<40;page++){
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(),7000)
    let body
    try{
      const res=await fetch('https://foxcoin-185-200-243-220.sslip.io/api/service/history?limit=100&offset='+offset,
        {headers:{Authorization:'Bearer '+token},redirect:'error',signal:controller.signal})
      if(!res.ok)throw Error([401,403].includes(res.status)?'auth':res.status===429?'limit':'network')
      body=await res.json()
    }catch(e){
      if(['auth','limit'].includes(e.message))throw e
      throw Error(e instanceof SyntaxError?'format':'network')
    }finally{clearTimeout(timer)}
    if(body.status!=='ok'||!Array.isArray(body.data))throw Error()
    for(const r of body.data)await applyReceipt(s,uid,r)
    if(body.next_offset==null)return
    if(!Number.isInteger(body.next_offset)||body.next_offset<=offset)throw Error()
    offset=body.next_offset
  }
  throw Error()
}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
export async function onRequestPost({request,env}){
  try{
    const db=env.DB||env.WINVEX_DB, token=env.FOXCOIN_KEY?.trim()||env.FOXCOIN_ACCESS_KEY?.trim()
    if(!db||request.headers.get('content-type')!=='application/json')return reply({},400)
    const raw=await request.text()
    if(raw.length>16384)return reply({},400)
    const c=JSON.parse(raw)
    if(!c||Array.isArray(c)||typeof c!=='object'||typeof c.action!=='string')return reply({},400)
    if((Object.hasOwn(c,'id')&&c.action!=='cancelWithdrawal')||identityFields.some(name=>Object.hasOwn(c,name)))return reply({},403)
    const uid=await identify(c.auth,env.BOT_TOKEN||env.TELEGRAM_BOT_TOKEN)
    if(!uid)return reply({},403)
    const admin=isAdmin(uid),adminAction=staffActions.has(c.action)
    if(adminAction&&!admin)return reply({},403)
    if(c.action!=='number'&&['ladder','mineOffer',...instantKinds].includes(c.action))
      return reply({error:'Игра удалена из каталога. Ставка не списана.'})
    if(!adminAction&&!playerActions.has(c.action))return reply({},403)
    if((!admin&&c.test)||(['grantTest','scenario'].includes(c.action)&&!isAdmin(c.target)))
      return reply({error:'Тестовый режим доступен только администраторам.'},403)
    if(c.action==='number'&&(c.gameVersion!=='lake90'||!Number.isInteger(c.step)||c.step<1||c.step>59||typeof c.test!=='boolean'))return reply({error:'Обновите условия игры.'})
    const track=fn=>logged(db,uid,c,fn)
    if(c.action==='pier')return reply(await pier(db,uid,c))
    if(c.action==='express')return reply(await express(db,uid,c))
    if(c.action==='polar')return reply(await polar(db,uid,c))
    if(c.action==='cabin')return reply(await cabin(db,uid,c))
    if(['league','playerCard'].includes(c.action))return reply(await league(db,uid,c,Date.now()))
    if(c.action==='analytics')return reply(await report(db,c.days))
    if(c.action==='historyPage'){
      if(!Number.isSafeInteger(c.offset)||c.offset<0)return reply({},400)
      const {results}=await db.prepare(`SELECT id,kind,started,${betAmounts} FROM winvex_bets b WHERE uid=? AND payout IS NOT NULL AND instr(kind,':')=0 ORDER BY started DESC,id DESC LIMIT 20 OFFSET ?`).bind(uid,c.offset).all()
      return reply({history:results})
    }
    if(c.action==='myRound')return reply(await ownRound(db,uid,c.bet))
    if(c.action==='room'){
      await setupRates(db)
      return reply({players:[],history:[]})
    }
    if(c.action==='withdrawTreasury')return reply(await track(()=>queueTreasuryWithdrawal(db,uid,c)))
    if(c.action==='fundReserve'){
      if(!isAdmin(uid))return reply({},403)
      const result=await track(()=>fundReserve(db,uid,parseStake(c.amount),c.version))
      if(!result.ok)return reply(result)
      return reply({funded:true,score:formatFC(result.score),version:result.version})
    }
    if(c.action==='presence'){
      const stamp=Date.now()
      await db.prepare('CREATE TABLE IF NOT EXISTS winvex_presence(uid INTEGER PRIMARY KEY,stamp INTEGER)').run()
      await db.prepare('INSERT OR REPLACE INTO winvex_presence VALUES(?,?)').bind(uid,stamp).run()
      return reply(await db.prepare('SELECT count(*) online FROM winvex_presence WHERE stamp>?').bind(stamp-50000).first())
    }
    if(c.action==='personal')return reply(await overview(db,uid,Date.now()))
    if(c.action==='leaders')return reply(await leaders(db,uid,c,Date.now()))
    if(['risk','setRisk','pauseAll'].includes(c.action))return reply(await track(()=>riskPanel(db,c)))
    if(c.action==='treasury')return reply({treasury:await readTreasury(db),now:Date.now()})
    if(['rates','setRate','setLuck'].includes(c.action))return reply(await track(()=>ratesPanel(db,c)))
    if(adminAction){
      if(c.action==='ban'&&isAdmin(c.target))return reply({error:'Administrator account'},403)
      const data=await track(()=>dashboard(db,c,OWNER))
      for(const row of data.rows||[])row.admin=isAdmin(row.uid)
      return reply(data)
    }
    const user=JSON.parse(new URLSearchParams(c.auth).get('user'))
    const username=typeof user.username==='string'?user.username.slice(0,64):''
    const now=Date.now()
    const q=(sql,...args)=>db.prepare(sql).bind(...args)
    await setupRates(db)
    if(c.action==='flight'){
      const r=await currentFlight(db)
      const history=c.history?(await db.prepare('SELECT min(stop,1000) AS x FROM crash_flights WHERE id<? ORDER BY id DESC LIMIT 5').bind(r.id).all()).results.map(f=>f.x):undefined
      return reply({...publicFlight(r,Date.now()),history})
    }
    await setupRisk(db)
    const userRow=()=>q(`SELECT data,(SELECT config FROM winvex_limits WHERE id=1) config,(SELECT revision FROM winvex_limits WHERE id=1) revision,
      (SELECT max(id) FROM winvex_rates WHERE kind='crash') crashRev,
      (SELECT max(id) FROM winvex_rates WHERE kind='mines') minesRev,
      (SELECT rate FROM winvex_rates WHERE kind='crash' ORDER BY id DESC LIMIT 1) crash,
      (SELECT rate FROM winvex_rates WHERE kind='mines' ORDER BY id DESC LIMIT 1) mines,
      (SELECT chance FROM real_mines_luck WHERE id=1 AND enabled=1) luck,
      (SELECT chance FROM real_mines_luck WHERE id=1 AND enabled=2) firstChance,
      (SELECT revision FROM real_mines_luck WHERE id=1) luckRevision
      FROM winvex_v2 WHERE uid=?`,uid).first()
    let row
    try{row=await userRow()}
    catch(e){
      if(!String(e).includes('no such table'))throw e
      await db.prepare('CREATE TABLE IF NOT EXISTS winvex_v2(uid INTEGER PRIMARY KEY,data TEXT NOT NULL)').run()
    }
    if(!row){
      const joined=Math.floor(Date.now()/1000)*1000
      // The unique Telegram uid makes this gift atomic with registration.
      const welcome={period:'gift',at:joined,amount:500e6,left:500e6}
      const init={username,joined,prizes:[welcome],version:0,score:0,total:0,receipts:[],game:null,result:'',checked:0,ok:false}
      await q('INSERT OR IGNORE INTO winvex_v2 VALUES(?,?)',uid,JSON.stringify(init)).run()
    }
    let relay=false,cloudSync=0,workerSync=0
    try{
      const beat=await db.prepare('SELECT max(CASE WHEN id=1 THEN stamp END) localAt,max(CASE WHEN id=2 THEN stamp END) cloudAt,max(CASE WHEN id=3 THEN stamp END) workerAt FROM winvex_sync WHERE id IN (1,2,3)').first()
      relay=!!beat?.localAt&&Math.abs(Date.now()-beat.localAt)<65000
      if(beat?.workerAt&&Math.abs(Date.now()-beat.workerAt)<75000)workerSync=beat.workerAt
      if(beat?.cloudAt&&Math.abs(Date.now()-beat.cloudAt)<15*60000)cloudSync=beat.cloudAt
    }catch(e){if(!String(e).includes('no such table'))throw e}
    for(let retry=0;retry<4;retry++){
      if(!row)row=await userRow()
      let s=JSON.parse(row.data)
      // An unflagged request would otherwise resume an old practice game.
      if(!admin&&s.practice?.game){
        if(['open','cash','mines'].includes(c.action))return reply({error:'Обновите приложение.'},403)
        s.practice.suspendedGame=s.practice.game
        s.practice.game=null
        s.version++
      }
      if(c.action==='withdraw'){
        if(c.auto!==true)return reply({error:'Перезапустите приложение для автоматического вывода.'})
        if(!await autoOnline(db))return reply({error:'Автовывод временно недоступен. Средства не списаны.'})
      }
      if(['withdraw','cancelWithdrawal'].includes(c.action)){
        const error=reserve(s,c)
        if(error)return reply({error})
      }
      if(s.username!==username)s.username=username
      s.photo=photo(user.photo_url)
      s.leagueKey??=crypto.randomUUID()
      if(c.bonus&&c.test)return reply({error:'Выберите один баланс.'})
      const limits=clientLimits(row.config,row.revision)
      const event={at:now,action:c.action,cell:Number.isInteger(c.cell)?c.cell:undefined}
      const rates={crash:row.crash,mines:row.mines}
      const terms={crash:row.crashRev,mines:row.minesRev}
      if(c.action==='mines'){
        if(c.test!==true){
          if((c.firstChance??null)!==row.firstChance||row.firstChance!=null&&c.luckRevision!==row.luckRevision)
            return reply({error:'Шанс изменился. Проверьте условия перед ставкой. FC не списаны.'})
          event.firstChance=row.firstChance
          event.luckRevision=row.luckRevision
        }
        if(c.gameVersion!=='amber1'||c.termsId!==terms.mines||c.limitRevision!==limits.revision||
           c.version!==s.version||s.game||s.practice?.game)
          return reply({error:'Обновите условия раунда. Новая ставка не списана.'})
        if(c.test!==true&&(!limits.mines.enabled||row.luck!==(c.luck??null)))
          return reply({error:'Приём на паузе или условия изменились. Ставка не списана.'})
      }
      if(c.action==='cash'&&c.roundId!=null&&c.roundId!==(s.game||s.practice?.game)?.id)
        return reply({error:'Раунд уже завершён. Обновите баланс.'})
      let shared=null
      if(c.action==='crash'){
        if(c.gameVersion!=='ember1'||s.game||s.practice?.game||s.version!==c.version||
          c.termsId!==terms.crash||typeof c.test!=='boolean')
          return reply({error:'Обновите условия полёта. Ставка не списана.'})
        shared=await currentFlight(db)
        if(shared.id!==c.flightId||shared.rev!==terms.crash||Date.now()>=shared.start||s.lastFlight===shared.id)
          return reply({error:'Приём закрыт. Дождитесь следующего полёта.'})
      }
      if(c.action==='number'&&(s.game||s.practice?.game||c.version!==s.version||typeof s.score!=='number'&&!c.test))
        return reply({error:'Обновите баланс и завершите активный раунд.'})
      if(c.action==='pass'&&(c.test!==false||s.game||s.practice?.game||c.version!==s.version||c.gameVersion!=='pass1'))
        return reply({error:'Проверьте активную игру и обновите баланс.'})
      if(c.action==='passStep'&&s.game?.kind!=='pass')return reply({error:'Раунд завершён.'})
      const problem=await beforePlay(s,c,now,event)
      if(problem)return reply({error:problem})
      if(!c.test&&!s.game&&!s.practice?.game&&(shared||event.proof)&&['mines','number','crash'].includes(c.action)){
        event.betId=crypto.randomUUID()
        event.second=await secondChance(shared?JSON.parse(shared.proof):event.proof,event.betId)
      }
      // Amber quotes the entire board. Keep the pause and revision guards above.
      const game=play(s,c,now,event,rates,c.action==='mines'?undefined:limits,row.luck,shared)
      if(event.start&&!event.test&&event.round.kind==='mines'){
        event.risk={revision:limits.revision}
        event.round.exposure=mineQuote(25,c.mines,25-c.mines,rates.mines,event.round.stake,event.firstChance,event.round.total).payout
      }
      if(event.start&&!event.test&&event.round.kind==='mines')event.checkLuck=true
      if(event.error)return reply({error:event.error,limits})
      const manual=c.action==='sync'
      const interval=s.issue==='limit'?60000:manual?5000:s.ok?15000:60000
      if(!event.round&&!relay&&!workerSync&&(!cloudSync||manual)&&token&&(manual||c.action==='view')&&!game&&Date.now()-s.checked>=interval){
        const copy=structuredClone(s)
        try{await sync(uid,copy,token);s=copy;s.ok=true;s.issue=null}
        catch(e){s.ok=false;s.issue=['auth','limit','network'].includes(e.message)?e.message:'format'}
        s.checked=Date.now()
      }
      if(!await save(db,uid,row,s,event)){
        row=null;continue
      }
      // Public responses contain the quoted payouts and terms revisions only.
      const adjust=inverse=>(inverse*8685+315)/10000
      const firstPicks=Array.from({length:24},(_,i)=>rates.mines===90?adjust(25/(24-i)):rates.mines*25/(100*(24-i)))
      if(game){
        if(game.kind==='mines'){
          let factor=game.rtp/100
          for(let i=0;i<=game.opened.length;i++)factor*=i===0&&game.firstChance!=null?100/game.firstChance:(game.size-i)/(game.size-game.mines-i)
          game.nextPick=s.game?.total?adjust(factor/0.9):factor
        }
        delete game.rtp
      }
      const hideResult=!admin&&s.lastRound?.test
      return reply({prizes:s.prizes||[],bonusHistory:s.bonusHistory||[],commit:s.nextDraw?.hash,personal:s.personal,joined:s.joined,username,limits,terms,firstPicks,firstChance:row.firstChance,luckRevision:row.luckRevision,firstQuote:row.firstChance==null?null:rates.mines===90?adjust(100/row.firstChance):rates.mines/row.firstChance,boards,lastFlight:s.lastFlight,luck:row.luck,...(admin?{scenarios:s.practice?.scenarios||{},testCrashMax:practiceCrashMax(s.practice?.score||0)/UNIT,testScore:formatFC(s.practice?.score||0)}:{}),banned:!!s.banned,lastRound:hideResult?null:s.lastRound,pending:s.pending,withdrawals:(s.withdrawals||[]).slice(0,5),canWithdraw:true,uid,admin,version:s.version,game,result:hideResult?'':s.result,score:formatFC(s.score),
        total:String(s.total/UNIT),payments:s.receipts.sort((a,b)=>b[1]-a[1]).slice(0,10).map(r=>r.slice(0,2)),
        syncIssue:uid===OWNER?(token?s.issue:'config'):null,relay,cloudSync,workerSync,enabled:relay||!!workerSync||!!cloudSync||Boolean(token&&s.ok),demo:false})
    }
    return reply({},409)
  }catch{return reply({},400)}
}
