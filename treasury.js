export async function writeTreasury(db,payload){
  const {balance,hold,at,service}=payload
  if(service!=='64a9c1b9030d'||!Number.isFinite(balance)||!Number.isFinite(hold)||
    !Number.isSafeInteger(at)||Math.abs(Date.now()-at)>90000)return false
  await db.prepare('CREATE TABLE IF NOT EXISTS winvex_treasury(id INTEGER PRIMARY KEY, balance REAL NOT NULL, hold REAL NOT NULL, stamp INTEGER NOT NULL)').run()
  await db.prepare('INSERT INTO winvex_treasury VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET balance=excluded.balance,hold=excluded.hold,stamp=excluded.stamp WHERE excluded.stamp>winvex_treasury.stamp').bind(balance,hold,at).run()
  const row=await readTreasury(db)
  return row?.stamp===at&&row.balance===balance&&row.hold===hold
}

export async function readTreasury(db){
  try{
    return await db.prepare('SELECT balance,hold,stamp FROM winvex_treasury WHERE id=1').first()
  }catch(e){
    if(String(e).includes('no such table'))return null
    throw e
  }
}
