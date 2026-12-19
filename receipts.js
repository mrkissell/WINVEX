import {changeBalance} from './amounts.js'
export const refunded='40cc7d5a21ef490f52b7d0b0c0d6d15b9e5196b12f650ceb6bbda27a2ce56b83'
export async function applyReceipt(s,uid,r){
  const t=Date.parse(r.created_at), id=r.unique_id
  if(r.side!=='to_service'||r.service_id!=='64a9c1b9030d'||r.user_id!==uid||
     !(t>=s.joined)||typeof id!=='string'||!id.trim()||s.receipts.some(a=>a[2]===id))return
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id))
  if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')===refunded)return
  const amount=Math.round(r.sum*1e6)
  if(!Number.isSafeInteger(amount)||amount<=0||amount/1e6!==r.sum||!Number.isSafeInteger(s.total+amount))throw Error()
  s.receipts.push([String(r.sum),t/1000,id])
  changeBalance(s,amount)
  s.total+=amount
}
