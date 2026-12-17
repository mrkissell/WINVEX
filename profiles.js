export function normalizeName(raw){
  return String(raw||'').trim().replace(/^(?:https?:\/\/)?(?:www\.)?t\.me\//i,'').replace(/^@/,'').split(/[/?#]/)[0].trim().toLowerCase().slice(0,64)
}
