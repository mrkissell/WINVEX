export const OWNER=8716738710
const admins=new Set([OWNER,6036759969,5902905385])
export const isAdmin=uid=>admins.has(uid)
