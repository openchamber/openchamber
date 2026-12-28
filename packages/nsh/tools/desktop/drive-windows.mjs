import { spawnSync } from "node:child_process";
import { copyFile, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const TASK = "openchamber-nsh-drive";
const NET = join(process.env.SystemRoot ?? "C:\\Windows", "Microsoft.NET\\Framework64\\v4.0.30319");
const quoted = (text) => `'${text.replaceAll("'", "''")}'`;

function powershell(script) {
  const ran = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';${script}`], { encoding: "utf8", windowsHide: true });
  if (ran.error) throw ran.error;
  if (ran.status !== 0) throw new Error(ran.stderr.trim());
  return ran.stdout.trim();
}

export function processesOf(app) {
  const listed = powershell(`Get-CimInstance Win32_Process | ? { $_.ExecutablePath -and $_.ExecutablePath.StartsWith(${quoted(`${app}\\`)}, 'OrdinalIgnoreCase') } | % ProcessId`);
  return listed.split(/\s+/).filter(Boolean).map(Number);
}

export async function open({ app, home, folder, log, environment }) {
  const name = readdirSync(app).find((file) => file.endsWith(".exe"));
  if (!name) throw new Error(`${app} holds no program`);
  const local = { USERPROFILE: home, APPDATA: join(home, "roaming"), LOCALAPPDATA: join(home, "local"), TEMP: join(home, "tmp"), TMP: join(home, "tmp") };
  await writeFile(join(folder, "launch.json"), JSON.stringify({ file: join(app, name), log, environment: { ...environment, ...local } }));
  const source = join(folder, "drive.cs");
  await copyFile(join(import.meta.dirname, "drive-windows.cs"), source);
  const helper = join(folder, "drive.exe");
  const libraries = ["System.dll", "System.Core.dll", "System.Drawing.dll", "System.Windows.Forms.dll", "System.Web.Extensions.dll", "WPF\\UIAutomationClient.dll", "WPF\\UIAutomationTypes.dll", "WPF\\WindowsBase.dll"];
  const compiled = spawnSync(join(NET, "csc.exe"), ["/nologo", "/target:winexe", `/out:${helper}`, ...libraries.map((library) => `/r:${join(NET, library)}`), source], { encoding: "utf8", windowsHide: true });
  if (compiled.status !== 0) throw new Error(`The Windows driver did not compile: ${compiled.stdout ?? compiled.error}`);
  powershell(`$a = New-ScheduledTaskAction -Execute ${quoted(helper)} -Argument ${quoted(`"${folder}"`)}
$p = New-ScheduledTaskPrincipal -UserId (whoami) -LogonType Interactive
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 6)
$null = Register-ScheduledTask -TaskName ${TASK} -Action $a -Principal $p -Settings $s -Force
Start-ScheduledTask ${TASK}`);
}

export const forget = () => powershell(`Unregister-ScheduledTask -TaskName ${TASK} -Confirm:$false`);
