// Ledger values are integer micro-FC. Keep legacy JSON numbers when exact,
// and use decimal strings outside the safe range of a JavaScript number.
export function pack(n){
  return Number.isSafeInteger(Number(n))?Number(n):String(n)
}
export function parseMineStake(raw){
  if(typeof raw!=='string'&&typeof raw!=='number')return 0
  const parts=/^(\d+)(?:[.,](\d{1,6}))?$/.exec(String(raw))
  if(!parts)return 0
  return pack(BigInt(parts[1]+(parts[2]||'').padEnd(6,'0')))
}
export function formatFC(n){
  const digits=String(n).padStart(7,'0')
  const fraction=digits.slice(-6).replace(/0+$/,'')
  return digits.slice(0,-6)+(fraction?'.'+fraction:'')
}
export function displayFC(n){
  const exact=formatFC(n)
  return String(Number(exact))===exact?Number(exact):exact
}
export function changeBalance(wallet,delta){
  const next=BigInt(wallet.score)+BigInt(delta)
  if(next<0n)throw Error('Insufficient balance')
  wallet.score=pack(next)
}
