import {ensure} from './management.js'

let initialized
export async function setupRates(db){
  if(initialized===db)return
  await db.prepare('CREATE TABLE IF NOT EXISTS winvex_rates(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,rate INTEGER NOT NULL CHECK(rate BETWEEN 1 AND 100),since INTEGER NOT NULL)').run()
  const now=Date.now()
  await db.prepare('CREATE TABLE IF NOT EXISTS winvex_rate_updates(tag TEXT PRIMARY KEY)').run()
  if(!await db.prepare("SELECT tag FROM winvex_rate_updates WHERE tag='total90'").first()){
    await db.batch([
      ...['crash','mines'].map(kind=>db.prepare("INSERT INTO winvex_rates(kind,rate,since) SELECT ?,90,? WHERE NOT EXISTS(SELECT 1 FROM winvex_rate_updates WHERE tag='total90')").bind(kind,now)),
      db.prepare("INSERT OR IGNORE INTO winvex_rate_updates VALUES('total90')")
    ])
  }
  const reviewTag='all-games-90-review-1'
  if(!await db.prepare('SELECT tag FROM winvex_rate_updates WHERE tag=?').bind(reviewTag).first()){
    const updates=['crash','mines'].map(kind=>db.prepare(
      'INSERT INTO winvex_rates(kind,rate,since) SELECT ?,90,? WHERE (SELECT rate FROM winvex_rates WHERE kind=? ORDER BY id DESC LIMIT 1) IS NOT 90 AND NOT EXISTS(SELECT 1 FROM winvex_rate_updates WHERE tag=?)'
    ).bind(kind,now,kind,reviewTag))
    await db.batch([...updates,db.prepare('INSERT OR IGNORE INTO winvex_rate_updates VALUES(?)').bind(reviewTag)])
  }
  await db.prepare('CREATE TABLE IF NOT EXISTS real_mines_luck(id INTEGER PRIMARY KEY,enabled INTEGER NOT NULL,chance INTEGER NOT NULL,revision INTEGER NOT NULL)').run()
  await db.prepare('INSERT OR IGNORE INTO real_mines_luck VALUES(1,0,50,0)').run()
  initialized=db
}
export async function ratesPanel(db,c){
  await setupRates(db)
  await ensure(db)
  if(c.action==='setLuck'){
    if(c.scope!=='first-pick')return {error:'Перезапустите приложение для настройки бонуса.'}
    if(typeof c.enabled!=='boolean'||!Number.isInteger(c.chance)||c.chance<20||c.chance>100||!Number.isSafeInteger(c.revision))
      return {error:'Выберите шанс от 20 до 100%.'}
    // 0 = off, 1 = previous shield, 2 = direct probability. Preserve old settings until saved.
    const result=await db.prepare('UPDATE real_mines_luck SET enabled=?,chance=?,revision=revision+1 WHERE id=1 AND revision=?')
      .bind(c.enabled?2:0,c.chance,c.revision).run()
    if(!result.meta.changes)return {error:'Настройки изменились. Откройте RTP заново.'}
  }
  if(c.action==='setRate'){
    if(!['mines','crash'].includes(c.kind)||!Number.isInteger(c.rate)||c.rate<1||c.rate>100||!Number.isSafeInteger(c.revision))
      return {error:'Укажите целый процент от 1 до 100.'}
    const result=await db.prepare(`INSERT INTO winvex_rates(kind,rate,since)
      SELECT ?,?,? WHERE (SELECT max(id) FROM winvex_rates WHERE kind=?)=?`)
      .bind(c.kind,c.rate,Date.now(),c.kind,c.revision).run()
    if(!result.meta.changes)return {error:'Настройки уже обновлены. Откройте RTP заново.'}
  }
  const {results}=await db.prepare(`SELECT r.id,r.kind,r.rate,r.since,count(b.id) rounds,
      total(b.stake) stakes,total(b.payout) paid
    FROM winvex_rates r LEFT JOIN winvex_bets b
      ON b.kind=r.kind AND b.started>=r.since AND b.payout IS NOT NULL
    WHERE r.id IN (SELECT max(id) FROM winvex_rates GROUP BY kind)
    GROUP BY r.id ORDER BY r.kind`).all()
  return {rates:results,quickRate:90,luck:await db.prepare('SELECT enabled,chance,revision FROM real_mines_luck WHERE id=1').first()}
}
