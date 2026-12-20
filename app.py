import hashlib, hmac, json, math, os, secrets, sqlite3, sys, time, threading
from datetime import datetime
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl
from urllib.request import Request, urlopen
from contextlib import closing

ROOT = Path(__file__).resolve().parent
ADMIN = 8716738710
SERVICE = '64a9c1b9030d'
DEMO = '--demo' in sys.argv
DB = ROOT / ('sandbox.db' if DEMO else 'fox-live.db')
TOKEN = KEY = ''
last_sync = 0


def identify(raw):
    if not isinstance(raw,str) or not raw:
        raise PermissionError
    pairs = parse_qsl(raw, strict_parsing=True)
    if any(not k or not k.isascii() or not k.replace('_','a').isalnum()
           or any(ch in v for ch in '\r\n\0') for k,v in pairs):
        raise PermissionError
    data = dict(pairs)
    signature = data.pop('hash', '')
    check = '\n'.join(f'{k}={data[k]}' for k in sorted(data))
    secret = hmac.digest(b'WebAppData', TOKEN.encode(), 'sha256')
    expected = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if (not TOKEN or len(data)+1 != len(pairs) or not hmac.compare_digest(expected,signature)
            or not -30 <= time.time()-int(data['auth_date']) <= 3600):
        raise PermissionError
    uid = json.loads(data['user'])['id']
    if type(uid) is not int or not 0 < uid < 2**53:
        raise PermissionError
    return uid


def init():
    with closing(sqlite3.connect(DB)) as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS players(id INTEGER PRIMARY KEY, joined REAL,
          score TEXT DEFAULT '0', round TEXT, version INTEGER DEFAULT 0,
          result TEXT DEFAULT '', checked REAL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS receipts(tx TEXT PRIMARY KEY, user INTEGER, amount TEXT, stamp REAL);
        CREATE TABLE IF NOT EXISTS ledger(user INTEGER, delta TEXT, reason TEXT, stamp REAL);
        """)


def history():
    offset = 0
    for _ in range(100):
        req = Request(f'https://foxcoin-185-200-243-220.sslip.io/api/service/history?limit=100&offset={offset}',
                      headers={'Authorization':'Bearer '+KEY})
        with urlopen(req,timeout=6) as res:
            page = json.load(res,parse_float=Decimal)
        if page['status'] != 'ok':
            raise ValueError
        for item in page['data']:
            if (item['service_id'],item['side']) != (SERVICE,'to_service'):
                continue
            uid = item['user_id']
            stamp = datetime.fromisoformat(item['created_at'])
            amount = Decimal(str(item['sum']))
            tx = item['unique_id']
            if (stamp.tzinfo and type(uid)==int and amount.is_finite() and amount>0
                    and isinstance(tx,str) and tx.strip()):
                yield tx,uid,str(amount),stamp.timestamp()
        nxt = page.get('next_offset')
        if nxt is None:
            return
        if type(nxt)!=int or nxt<=offset:
            break
        offset = nxt
    raise ValueError


def credit(db, records):
    with db:
        db.execute('BEGIN IMMEDIATE')
        for tx,uid,amount,stamp in records:
            row = db.execute('SELECT score,joined FROM players WHERE id=?',(uid,)).fetchone()
            if hashlib.sha256(tx.encode()).hexdigest() == '40cc7d5a21ef490f52b7d0b0c0d6d15b9e5196b12f650ceb6bbda27a2ce56b83':
                continue
            if not row or stamp < row[1]:
                continue
            if db.execute('INSERT OR IGNORE INTO receipts VALUES(?,?,?,?)',(tx,uid,amount,stamp)).rowcount:
                total = Decimal(row[0])+Decimal(amount)
                db.execute('UPDATE players SET score=? WHERE id=?',(str(total),uid))
                db.execute('INSERT INTO ledger VALUES(?,?,?,?)',(uid,amount,'deposit',stamp))


def monitor():
    global last_sync
    with closing(sqlite3.connect(DB)) as db:
        while True:
            try:
                records = list(history())
                credit(db,records)
                last_sync = time.time()
                time.sleep(15)
            except Exception as error:
                print('FoxCoin:',type(error).__name__,flush=True)
                time.sleep(60)


def play(db, uid, cmd):
    action = cmd.get('action','view')
    if action=='admin' and uid!=ADMIN:
        raise PermissionError
    with db:
        db.execute('BEGIN IMMEDIATE')
        now = time.time()
        db.execute('INSERT OR IGNORE INTO players(id,joined,score) VALUES(?,?,?)',(uid,int(now),'100' if DEMO else '0'))
        score,raw,v,result = db.execute('SELECT score,round,version,result FROM players WHERE id=?',(uid,)).fetchone()
        score = Decimal(score)
        g = json.loads(raw) if raw else None
        valid = cmd.get('version')==v
        if valid and not g and action in ('crash','mines'):
            stake=Decimal(str(cmd.get('stake',10)).replace(',','.'))
            mines=cmd.get('mines',3)
            if not stake.is_finite() or not 0<stake<=score or stake.as_tuple().exponent < -6:
                return {'error':'Проверьте сумму ставки'}
            if type(mines)!=int or not 1<=mines<=24:
                return {'error':'Выберите от 1 до 24 мин'}
            g = dict(kind=action,start=now,opened=[],stake=str(stake),size=25)
            if action=='mines':
                g['bombs'] = secrets.SystemRandom().sample(range(25),mines)
            else:
                g['limit'] = min(1000,max(100,97000000//(secrets.randbelow(1000000)+1)))
            score -= stake
            db.execute('INSERT INTO ledger VALUES(?,?,?,?)',(uid,str(-stake),action,now))
            result = ''
        visible = None
        if g:
            flying = g['kind']=='crash'
            size=g.get('size',16)
            bombs=len(g.get('bombs',[]))
            stake=Decimal(g.get('stake','10'))
            lost = False
            if flying:
                x = 100+int(max(0,now-g['start'])*10)
                lost = x>=g['limit']
            else:
                i = cmd.get('cell')
                if valid and action=='open' and type(i)==int and 0<=i<size and i not in g['opened']:
                    lost = i in g['bombs']
                    if not lost:
                        g['opened'].append(i)
                n = len(g['opened'])
                x = 97*math.comb(size,n)//math.comb(size-bombs,n) if n else 100
            payout=Decimal(int(stake*x*10000))/1000000
            if lost:
                result = (f"Краш на {g['limit']/100:.2f}×" if flying else 'Мина')+f' · −{stake} FC'
                g = None
            elif (valid and action=='cash' and (flying or g['opened'])) or len(g['opened'])==size-bombs:
                score += payout
                db.execute('INSERT INTO ledger VALUES(?,?,?,?)',(uid,str(payout),'payout',now))
                result = f'Забрали {payout} FC при {x/100:.2f}×'
                g = None
            else:
                visible = dict(kind=g['kind'],opened=g['opened'],x=x,stake=float(stake),
                               size=size,mines=bombs,elapsed=int((now-g['start'])*1000),payout=float(payout))
        if DEMO and not g and score<=0:
            score = 100
            result += ' · Запас восстановлен до 100'
        encoded = json.dumps(g) if g else None
        if encoded!=raw or (valid and action in ('crash','mines') and raw is None):
            v += 1
            db.execute('UPDATE players SET score=?,round=?,version=?,result=? WHERE id=?',
                       (str(score),encoded,v,result,uid))
        payments = db.execute('SELECT amount,stamp FROM receipts WHERE user=? ORDER BY stamp DESC',(uid,)).fetchall()
        state = dict(uid=uid,score=str(score),game=visible,version=v,result=result,admin=uid==ADMIN,
                     total=str(sum(Decimal(a) for a,_ in payments)),payments=payments[:10],
                     enabled=bool(KEY) and not DEMO and 0<=now-last_sync<60,demo=DEMO)
        if action=='admin':
            count,active = db.execute('SELECT count(*),count(round) FROM players').fetchone()
            amounts = [Decimal(r[0]) for r in db.execute('SELECT amount FROM receipts')]
            state['stats'] = [count,active,len(amounts),str(sum(amounts))]
        return state


class Handler(BaseHTTPRequestHandler):
    def send(self, code, body, mime='application/json'):
        self.send_response(code)
        self.send_header('Content-Type',mime+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split('?')[0]
        assets = {'/lake.css': 'text/css; charset=utf-8', '/lake.js': 'text/javascript; charset=utf-8',
                  '/admin.css': 'text/css; charset=utf-8',
                  '/still-waters.mp3': 'audio/mpeg',
                  '/amber.css': 'text/css; charset=utf-8', '/amber.js': 'text/javascript; charset=utf-8',
                  '/shaft.png': 'image/png', '/tiles.png': 'image/png', '/moonlit-shore.mp3': 'audio/mpeg',
                  '/lake.png': 'image/png', '/rocks.png': 'image/png', '/cards.png': 'image/png'}
        if path in assets:
            return self.send(200, (ROOT/'public'/path[1:]).read_bytes(), assets[path])
        if self.path=='/status':
            return self.send(200,json.dumps(dict(demo=DEMO,ready=bool(TOKEN))).encode())
        if self.path.split('?')[0]!='/':
            return self.send_error(404)
        html = (ROOT/'index.html').read_bytes()
        if DEMO:
            html = html.replace(b'<script src="https://telegram.org/js/telegram-web-app.js"></script>', b'')
        self.send(200,html,'text/html')

    def do_POST(self):
        if self.path!='/api' or self.headers.get('Content-Type')!='application/json':
            return self.send_error(400)
        try:
            size = int(self.headers['Content-Length'])
            if not 0<size<=16384:
                raise ValueError
            cmd = json.loads(self.rfile.read(size))
            if cmd.get('action') in ('crash', 'mines'):
                return self.send(200, json.dumps({'error': 'Игра удалена из каталога.'}).encode())
            uid = 1 if DEMO else identify(cmd.get('auth',''))
            with closing(sqlite3.connect(DB)) as db:
                state = play(db,uid,cmd)
            self.send(200,json.dumps(state).encode())
        except PermissionError:
            self.send(403,b'{}')
        except Exception as exc:
            print(type(exc).__name__)
            self.send(400,b'{}')


if __name__=='__main__':
    if not DEMO:
        for line in (ROOT/'.env').read_text(encoding='utf-8-sig').splitlines():
            name,_,val = line.partition('=')
            if name in ('BOT_TOKEN','FOXCOIN_KEY','APP_URL'):
                os.environ.setdefault(name,val.strip())
        TOKEN = os.getenv('BOT_TOKEN','')
        KEY = os.getenv('FOXCOIN_KEY','')
        url = os.getenv('APP_URL','')
        if TOKEN and KEY:
            init()
            threading.Thread(target=monitor,daemon=True).start()
    if TOKEN and url.startswith('https://'):
        menu = dict(type='web_app',text='WINVEX',web_app={'url':url})
        try:
            req = Request(f'https://api.telegram.org/bot{TOKEN}/setChatMenuButton',
                          json.dumps({'menu_button':menu}).encode(),{'Content-Type':'application/json'})
            with urlopen(req,timeout=10) as res:
                if not json.load(res)['ok']:
                    raise ValueError
        except Exception:
            print('Telegram не принял кнопку меню. Проверьте токен, URL и соединение.')
    init()
    port = 8080 if DEMO else 8787
    print(f'http://127.0.0.1:{port}',flush=True)
    ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()
