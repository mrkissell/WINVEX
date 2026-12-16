import re
import subprocess
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parent
env = root/'.env'
server = None
proxy = None
try:
    if '--existing' not in sys.argv:
        proxy = subprocess.Popen(['ssh.exe','-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=accept-new',
            '-o','UserKnownHostsFile=winvex-host.log','-o','IdentityFile=none','-o','IdentityAgent=none',
            '-o','ServerAliveInterval=30','-R','80:127.0.0.1:8787','nokey@localhost.run'],
            stdout=subprocess.PIPE,text=True,encoding='utf8',errors='replace')
        for line in proxy.stdout:
            match = re.search(r'https://[a-z0-9.-]+\.lhr\.life\b',line)
            if match:
                break
        else:
            sys.exit('Не удалось открыть туннель')
        url = match.group()
        lines = [line for line in env.read_text(encoding='utf-8-sig').splitlines() if not line.startswith('APP_URL=')]
        env.write_text('\n'.join(lines+['APP_URL='+url])+'\n',encoding='utf8')
        print(url,flush=True)
        import threading
        def drain():
            for line in proxy.stdout:
                pass
        threading.Thread(target=drain,daemon=True).start()
    stamp = None
    while not proxy or proxy.poll() is None:
        if stamp!=env.stat().st_mtime_ns:
            stamp=env.stat().st_mtime_ns
            if server:
                server.terminate()
                server.wait()
            server=subprocess.Popen([sys.executable,str(root/'app.py')])
        if server.poll() is not None:
            sys.exit('Сервер остановлен. Проверьте порт 8787.')
        time.sleep(2)
finally:
    if proxy: proxy.terminate()
    if server:
        server.terminate()
