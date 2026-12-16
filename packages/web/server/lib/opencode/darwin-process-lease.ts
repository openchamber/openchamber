import { execFile, spawn, type ChildProcessByStdio, type SpawnOptions } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

// Ruby is supplied by macOS. Keep the program inline so the Web package and
// the VS Code bundle use the same launcher without a build-time native helper.
const ruby = '/usr/bin/ruby';
const rubyOptions = ['--disable=rubyopt,gems'];
const loadWaitid = String.raw`
require 'fiddle'

# Darwin wait.h: P_PID=1; WNOHANG|WEXITED|WNOWAIT=0x25.
# Darwin siginfo_t has si_pid as its fourth 32-bit field.
waitid = Fiddle::Function.new(Fiddle::Handle::DEFAULT['waitid'],
  [Fiddle::TYPE_INT, Fiddle::TYPE_INT, Fiddle::TYPE_VOIDP, Fiddle::TYPE_INT], Fiddle::TYPE_INT)
`;
const supervisor = loadWaitid + String.raw`
info = "\0" * 128
changes, notify = IO.pipe
Signal.trap("CHLD") { notify.write_nonblock(".", exception: false) }

begin
  binary = ARGV.shift
  child = Process.spawn([binary, binary], *ARGV, in: File::NULL, pgroup: true, close_others: true)
rescue SystemCallError
  warn "Could not start the managed OpenCode process"
  exit 127
end

def signal_group(signal, child)
  Process.kill(signal, -child)
rescue Errno::ESRCH
end

owns_child = true
observation_failed = false
begin
  loop do
    readable = IO.select([STDIN, changes]).first
    if readable.include?(STDIN) && STDIN.read_nonblock(1, exception: false).nil?
      signal_group("TERM", child)
      sleep 1.5
      break
    end
    next unless readable.include?(changes)
    changes.read_nonblock(4096, exception: false)
    result = nil
    loop do
      result = waitid.call(1, child, info, 0x25)
      break unless result < 0 && Fiddle.last_error == Errno::EINTR::Errno
    end
    if result < 0
      # ECHILD means we cannot prove the PID is still reserved for our child.
      owns_child = Fiddle.last_error != Errno::ECHILD::Errno
      observation_failed = true
      warn "Could not observe the managed OpenCode process"
      break
    end
    break if info.byteslice(12, 4).unpack1('i') == child
  end
ensure
  if owns_child
    # Reap only after the last signal, while the child's PID is still reserved.
    signal_group("KILL", child)
    Process.waitpid(child)
    status = $?
  end
end
exit 125 if observation_failed
exit(status.exitstatus || (128 + status.termsig))
`;

type LeasedChild = ChildProcessByStdio<Writable, Readable, Readable>;

export const canUseDarwinProcessLease = (options: Pick<SpawnOptions, 'cwd' | 'env'>) => new Promise<boolean>((resolve) => {
  execFile(ruby, [...rubyOptions, '-e', loadWaitid], { ...options, timeout: 2000 }, (error) => resolve(!error));
});

export const darwinProcessLeaseCommand = (binary: string, args: string[]) => ({
  binary: ruby, args: [...rubyOptions, '-e', supervisor, '--', binary, ...args],
});

export function spawnDarwinLeasedProcess(binary: string, args: string[], options: Pick<SpawnOptions, 'cwd' | 'env'>): LeasedChild {
  const launch = darwinProcessLeaseCommand(binary, args);
  return spawn(launch.binary, launch.args, {
    ...options,
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}
