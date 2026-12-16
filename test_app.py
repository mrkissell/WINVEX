import unittest, tempfile, sqlite3, json, hmac, time, urllib.parse, threading, urllib.request
from unittest.mock import patch
from pathlib import Path
import app

class Tests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.enterContext(patch.object(app,'DB',Path(temp.name)/'test.db'))
        self.enterContext(patch.object(app,'DEMO',True))
        app.init()
        self.db = sqlite3.connect(app.DB)
        self.addCleanup(self.db.close)

    def go(self,action='view',version=0,**extras):
        return app.play(self.db,42,dict(action=action,version=version,**extras))

    def test_auth(self):
        with patch.object(app,'TOKEN','test'):
            data = dict(auth_date=str(int(time.time())),user=json.dumps({'id':42}))
            key = hmac.digest(b'WebAppData',b'test','sha256')
            data['hash'] = hmac.digest(key,('auth_date='+data['auth_date']+'\nuser='+data['user']).encode(),'sha256').hex()
            self.assertEqual(app.identify(urllib.parse.urlencode(data)),42)
            data['user'] = json.dumps({'id':app.ADMIN})
            self.assertRaises(PermissionError,app.identify,urllib.parse.urlencode(data))
        self.assertRaises(PermissionError,self.go,'admin')
        self.assertIn('stats',app.play(self.db,app.ADMIN,{'action':'admin'}))

    def test_mines(self):
        with patch('app.secrets.SystemRandom.sample',return_value=[1,2,3]):
            self.assertNotIn('bombs',self.go('mines')['game'])
        self.assertEqual(self.go('mines')['score'],'90')
        self.go('open',1,cell=0)
        self.assertEqual(self.go('open',1,cell=1)['game']['opened'],[0])
        self.assertEqual(self.go('cash',2)['score'],'101.9')
        self.assertEqual(self.go('cash',2)['score'],'101.9')

    def test_crash(self):
        with patch('app.secrets.randbelow',return_value=484999),patch('app.time.time') as clock:
            clock.return_value=100
            self.assertNotIn('limit',self.go('crash')['game'])
            clock.return_value=105
            self.assertEqual(self.go('cash',1)['score'],'105')
            self.go('crash',2)
            clock.return_value=115
            self.assertEqual(self.go('cash',3)['score'],'95')

    def test_receipts(self):
        with patch.object(app,'DEMO',False):
            self.assertEqual(self.go()['score'],'0')
            self.assertIn('error',self.go('mines'))
            records=[('a',42,'10.25',time.time()),('old',42,'500',1)]
            app.credit(self.db,records*2)
            self.assertEqual(self.go()['total'],'10.25')
            with patch('app.secrets.SystemRandom.sample',return_value=[0,1,2]):
                self.assertEqual(self.go('mines')['score'],'0.25')
            app.credit(self.db,records)
            self.assertEqual(self.go('open',1,cell=0)['score'],'0.25')

    def test_http(self):
        with patch.object(app,'DEMO',True),app.ThreadingHTTPServer(('127.0.0.1',0),app.Handler) as srv:
            threading.Thread(target=srv.serve_forever,daemon=True).start()
            url='http://127.0.0.1:'+str(srv.server_port)
            try:
                with urllib.request.urlopen(url) as page:
                    self.assertIn(b'WINVEX',page.read())
                with urllib.request.urlopen(urllib.request.Request(url+'/api',b'{}',{'Content-Type':'application/json'})) as res:
                    self.assertTrue(json.load(res)['demo'])
            finally:
                srv.shutdown()
