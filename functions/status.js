export function onRequestGet({env}) {
  return Response.json({demo:false,ready:Boolean((env.DB||env.WINVEX_DB)&&(env.BOT_TOKEN||env.TELEGRAM_BOT_TOKEN))},
    {headers:{'Cache-Control':'no-store'}})
}
