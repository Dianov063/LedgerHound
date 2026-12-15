"""Local Linux/WSL proof. Own ephemeral Redis, private Unix socket, no TCP or app credentials."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import json, re, subprocess, tempfile, time

source = (Path(__file__).resolve().parents[2] / 'lib/telegram/store.ts').read_text(encoding='utf-8')
lua = re.search(r'export const STATE_CAS_LUA=`([^`]+)`', source).group(1)
with tempfile.TemporaryDirectory(prefix='lh78-redis-') as name:
    folder = Path(name)
    socket = str(folder / 'redis.sock')
    subprocess.run(['redis-server', '--port', '0', '--unixsocket', socket, '--unixsocketperm', '700',
                    '--daemonize', 'yes', '--pidfile', str(folder / 'pid'), '--logfile', str(folder / 'log'),
                    '--save', '', '--appendonly', 'no', '--dir', name], check=True, timeout=10)
    def redis(*args):
        return subprocess.check_output(['redis-cli', '--raw', '-s', socket, *args], text=True, timeout=10).strip()
    try:
        for _ in range(40):
            if Path(socket).exists():
                break
            time.sleep(.05)
        assert redis('PING') == 'PONG'
        script = folder / 'cas.lua'
        script.write_text(lua)
        def cas(expected, new):
            return redis('--eval', str(script), 'qa:state', ',', 'absent' if expected is None else 'present', expected or '', new, '86400')
        first = '{"v":1,"revision":1}'
        claimed = '{"v":1,"revision":1,"owner":"worker-one"}'
        newer = '{"v":1,"revision":2}'
        assert cas(None, first) == '1'
        assert cas(None, newer) == '0' and redis('GET', 'qa:state') == first
        assert 86390 <= int(redis('TTL', 'qa:state')) <= 86400
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _: cas(first, claimed), range(20)))
        assert results.count('1') == 1 and results.count('0') == 19
        assert cas(first, newer) == '0' and redis('GET', 'qa:state') == claimed
        assert cas(claimed, newer) == '1'
        assert cas(claimed, first) == '0' and redis('GET', 'qa:state') == newer
        assert redis('DEL', 'qa:state') == '1'
        assert cas(newer, first) == '0' and redis('EXISTS', 'qa:state') == '0'
        assert cas(None, first) == '1'
        print(json.dumps({'passed': True, 'privateSocket': True, 'tcpPort': 0, 'contenders': 20,
                          'successfulOwners': 1, 'staleOwnerFenced': True, 'absentAndExpiredGuards': True,
                          'ttlSeconds': 86400, 'applicationCredentialsUsed': False}))
    finally:
        redis('SHUTDOWN', 'NOSAVE')
