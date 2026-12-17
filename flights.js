import {crashLimit,play} from './games.js'
import {save} from './management.js'

let ready
export async function currentFlight(db,now=Date.now()){
  if(ready!==db){
    await db.prepare('CREATE TABLE IF NOT EXISTS crash_flights(id INTEGER PRIMARY KEY,start INTEGER NOT NULL,stop INTEGER NOT NULL,rate INTEGER NOT NULL,rev INTEGER NOT NULL)').run()
    ready=db
  }
  const latest=()=>db.prepare('SELECT * FROM crash_flights ORDER BY id DESC LIMIT 1').first()
  let r=await latest()
  if(!r||now>=r.start+(Math.min(r.stop,1000)-100)*100+2800){
    const rate=await db.prepare("SELECT id,rate FROM winvex_rates WHERE kind='crash' ORDER BY id DESC LIMIT 1").first()
    let n
    do{n=crypto.getRandomValues(new Uint32Array(1))[0]}while(n>=4294000000)
    const stop=crashLimit(rate.rate,n%1000000+1)
    // Only one contender can open the next flight.
    await db.prepare('INSERT OR IGNORE INTO crash_flights(id,start,stop,rate,rev) VALUES(?,?,?,?,?)')
      .bind((r?.id||0)+1,now+9500,stop,rate.rate,rate.id).run()
    r=await latest()
  }
  return r
}
export function publicFlight(r,now){
  const elapsed=now-r.start
  const x=100+Math.floor(Math.max(0,elapsed)/100)
  const phase=elapsed<0?'boarding':x>=Math.min(r.stop,1000)?'ended':'flying'
  return {id:r.id,start:r.start,now,phase,x:Math.min(x,r.stop,1000),capped:phase==='ended'&&r.stop>1000}
}
// A closed app cannot leave the maximum liability reserved indefinitely.
export async function closeExpired(db,now=Date.now()){
  const {results}=await db.prepare(`SELECT uid,data FROM winvex_v2
    WHERE (json_extract(data,'$.game.kind')='crash' OR json_extract(data,'$.practice.game.kind')='crash')
      AND coalesce(json_extract(data,'$.game.start'),json_extract(data,'$.practice.game.start')) +
        100*(min(coalesce(json_extract(data,'$.game.limit'),json_extract(data,'$.practice.game.limit')),
          coalesce(json_extract(data,'$.game.ceiling'),json_extract(data,'$.practice.game.ceiling'),1000))-100)<=?
    ORDER BY coalesce(json_extract(data,'$.game.start'),json_extract(data,'$.practice.game.start')) LIMIT 40`).bind(now).all()
  for(const row of results){
    const s=JSON.parse(row.data),ev={action:'settle',at:now}
    play(s,{action:'view'},now,ev)
    if(ev.round)await save(db,row.uid,row,s,ev)
  }
}
