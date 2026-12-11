import { spawn as nodeSpawn } from 'node:child_process';

// Keeps a Windows PC from going to sleep while the team is working.
// One hidden PowerShell child asks Windows for "system required" (the screen may still turn off)
// and keeps asking until it is killed, or until this app is gone.
// ES_CONTINUOUS (0x80000000) | ES_SYSTEM_REQUIRED (0x1) = 2147483649.
export const awakeScript = pid => [
  `$k = Add-Type -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);' -Name Awake -Namespace AgentCity -PassThru`,
  `while (Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue) { [void]$k::SetThreadExecutionState([uint32]2147483649); Start-Sleep -Seconds 60 }`,
].join('; ');

export function createAwake({ spawn = nodeSpawn, platform = process.platform, enabled = true, pid = process.pid, onChange = () => {} } = {}) {
  let child = null, broken = false;
  // Never the real PowerShell under node --test; a fake spawn is fine.
  const active = enabled && platform === 'win32' && !(spawn === nodeSpawn && process.env.NODE_TEST_CONTEXT);
  function stop() {
    if (!child) return;
    const c = child;
    child = null;
    try { c.kill(); } catch { /* already gone */ }
    onChange(false);
  }
  function start() {
    if (child || broken) return;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', awakeScript(pid)], { stdio: 'ignore', windowsHide: true });
    } catch { broken = true; child = null; return; }
    const c = child;
    c.on?.('error', () => { broken = true; if (child === c) child = null; }); // no PowerShell: give up quietly
    c.on?.('exit', () => { if (child === c) child = null; });             // died: the next tick starts a new one
    c.unref?.();
    onChange(true);
  }
  if (active) process.once('exit', stop);
  return {
    set(on) { if (!active) return false; if (on) start(); else stop(); return !!child; },
    stop,
    running: () => !!child,
  };
}
