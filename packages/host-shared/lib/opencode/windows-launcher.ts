import fs from 'node:fs';
import path from 'node:path';
import type { ManagedOpenCodeLaunchSpec } from './launch-contract.js';

const WINDOWS_BATCH_EXTENSIONS = new Set(['.cmd', '.bat', '.com']);

export function windowsLauncherResolver(isExecutable: (filePath: string) => boolean, nodeBinaryPath: () => string,
  bunBinaryPath: () => string, opencodeShimInterpreter: (file: string) => 'node' | 'bun' | null) {
  const WINDOWS_X64_NATIVE_PACKAGES = [
    path.join('@opencode', 'cli-windows-x64-baseline'),
    path.join('@opencode', 'cli-windows-x64'),
    'opencode-windows-x64-baseline',
    'opencode-windows-x64',
  ];

  const getWindowsNativeOpencodePackageNames = () => {
    if (process.arch === 'arm64') {
      return [path.join('@opencode', 'cli-windows-arm64'), 'opencode-windows-arm64'];
    }
    if (process.arch === 'x64') {
      return WINDOWS_X64_NATIVE_PACKAGES;
    }
    return [];
  };

  const OPENCODE_NPM_PACKAGE_DIRS = [path.join('@opencode', 'cli'), 'opencode-ai'];

  const resolveNativeOpencodeBinaryFromNodeModules = (nodeModulesDir: string | null) => {
    if (nodeModulesDir === null || nodeModulesDir.trim().length === 0) {
      return null;
    }

    for (const packageDir of OPENCODE_NPM_PACKAGE_DIRS) {
      const packageShim = path.join(nodeModulesDir, packageDir, 'bin', 'opencode.exe');
      if (isExecutable(packageShim)) {
        return packageShim;
      }
    }

    for (const packageName of getWindowsNativeOpencodePackageNames()) {
      const candidates = [
        path.join(nodeModulesDir, packageName, 'bin', 'opencode.exe'),
        ...OPENCODE_NPM_PACKAGE_DIRS.map((packageDir) =>
          path.join(nodeModulesDir, packageDir, 'node_modules', packageName, 'bin', 'opencode.exe')),
      ];
      for (const candidate of candidates) {
        if (isExecutable(candidate)) {
          return candidate;
        }
      }
    }

    return null;
  };

  const resolveOpencodeNodeLaunchSpecFromNodeModules = (nodeModulesDir: string | null): ManagedOpenCodeLaunchSpec | null => {
    if (nodeModulesDir === null || nodeModulesDir.trim().length === 0) {
      return null;
    }

    const launcher = path.join(nodeModulesDir, 'opencode-ai', 'bin', 'opencode');
    if (!isExecutable(launcher) && !fs.existsSync(launcher)) {
      return null;
    }

    const nodeBinary = nodeBinaryPath();
    return {
      binary: nodeBinary,
      args: [launcher],
      wrapperType: 'node-launcher',
    };
  };

  const resolveNodeModulesDirFromCmdWrapper = (wrapperPath: string) => {
    if (!wrapperPath) {
      return null;
    }

    try {
      const content = fs.readFileSync(wrapperPath, 'utf8');
      const launcherMatch = content.match(/node_modules[\\/]+(?:@opencode[\\/]+cli|opencode-ai)[\\/]+bin[\\/]+opencode/i);
      if (!launcherMatch) {
        return null;
      }

      const launcherPath = path.resolve(path.dirname(wrapperPath), launcherMatch[0].replace(/[\\/]+/g, path.sep));
      const depth = /[\\/]@opencode[\\/]/i.test(launcherMatch[0]) ? 4 : 3;
      let nodeModulesDir = launcherPath;
      for (let index = 0; index < depth; index += 1) nodeModulesDir = path.dirname(nodeModulesDir);
      return nodeModulesDir;
    } catch {
      return null;
    }
  };

  const resolveOpencodeNodeModulesDir = (opencodePath: string) => {
    if (opencodePath.trim().length === 0) {
      return null;
    }

    const normalized = path.resolve(opencodePath);
    const lower = normalized.toLowerCase();
    const fileDir = path.dirname(normalized);
    const nodeModulesCandidates: string[] = [];
    const pushCandidate = (candidate: string | null) => {
      if (candidate === null || candidate.trim().length === 0) {
        return;
      }
      if (!nodeModulesCandidates.includes(candidate)) {
        nodeModulesCandidates.push(candidate);
      }
    };

    if (lower.includes(`${path.sep}.bun${path.sep}bin${path.sep}opencode`)) {
      const bunRoot = path.dirname(path.dirname(normalized));
      pushCandidate(path.join(bunRoot, 'install', 'global', 'node_modules'));
    }

    if (lower.endsWith(`${path.sep}node_modules${path.sep}.bin${path.sep}opencode`)
      || lower.endsWith(`${path.sep}node_modules${path.sep}.bin${path.sep}opencode.cmd`)
      || lower.endsWith(`${path.sep}node_modules${path.sep}.bin${path.sep}opencode.bat`)
      || lower.endsWith(`${path.sep}node_modules${path.sep}.bin${path.sep}opencode.exe`)) {
      pushCandidate(path.dirname(fileDir));
    }

    if (lower.endsWith(`${path.sep}node_modules${path.sep}opencode-ai${path.sep}bin${path.sep}opencode`)) {
      pushCandidate(path.dirname(path.dirname(fileDir)));
    }

    if (lower.endsWith(`${path.sep}node_modules${path.sep}@opencode${path.sep}cli${path.sep}bin${path.sep}opencode`)
      || lower.endsWith(`${path.sep}node_modules${path.sep}@opencode${path.sep}cli${path.sep}bin${path.sep}opencode.exe`)) {
      pushCandidate(path.dirname(path.dirname(path.dirname(fileDir))));
    }

    if (path.basename(fileDir).toLowerCase() === 'npm') {
      pushCandidate(path.join(fileDir, 'node_modules'));
    }

    if (WINDOWS_BATCH_EXTENSIONS.has(path.extname(normalized).toLowerCase())) {
      pushCandidate(resolveNodeModulesDirFromCmdWrapper(normalized));
    }

    for (const candidate of nodeModulesCandidates) {
      if (resolveNativeOpencodeBinaryFromNodeModules(candidate) || resolveOpencodeNodeLaunchSpecFromNodeModules(candidate)) {
        return candidate;
      }
    }

    return null;
  };

  const resolveWindowsExecutablePath = (candidate: string) => {
    if (process.platform !== 'win32' || candidate.trim().length === 0) {
      return candidate;
    }

    const trimmed = candidate.trim();
    const ext = path.extname(trimmed).toLowerCase();
    if (ext) {
      return isExecutable(trimmed) ? trimmed : null;
    }

    const pathExt = process.env.PATHEXT || process.env.PathExt || '.COM;.EXE;.BAT;.CMD';
    for (const rawExt of pathExt.split(';')) {
      const normalizedExt = rawExt.trim();
      if (!normalizedExt) continue;
      const withExt = `${trimmed}${normalizedExt.startsWith('.') ? normalizedExt : `.${normalizedExt}`}`;
      if (isExecutable(withExt)) {
        return withExt;
      }
    }

    return isExecutable(trimmed) ? trimmed : null;
  };

  return (fallbackBinary: string): ManagedOpenCodeLaunchSpec => {
    const ext = path.extname(fallbackBinary).toLowerCase();
    const candidatePaths = [fallbackBinary];
    if (WINDOWS_BATCH_EXTENSIONS.has(ext)) {
      candidatePaths.push(fallbackBinary.slice(0, -ext.length) + '.exe');
    }

    for (const candidate of candidatePaths) {
      const nodeModulesDir = resolveOpencodeNodeModulesDir(candidate);
      const nativeBinary = resolveNativeOpencodeBinaryFromNodeModules(nodeModulesDir);
      if (nativeBinary) {
        return {
          binary: nativeBinary,
          args: [],
          wrapperType: nativeBinary === fallbackBinary ? null : 'native-wrapper',
        };
      }

      const nodeLaunchSpec = resolveOpencodeNodeLaunchSpecFromNodeModules(nodeModulesDir);
      if (nodeLaunchSpec) {
        return nodeLaunchSpec;
      }

      const interpreter = opencodeShimInterpreter(candidate);
      if (interpreter === 'node') {
        return {
          binary: nodeBinaryPath(),
          args: [candidate],
          wrapperType: 'node-shebang',
        };
      }
      if (interpreter === 'bun') {
        return {
          binary: bunBinaryPath(),
          args: [candidate],
          wrapperType: 'bun-shebang',
        };
      }

      const directBinary = resolveWindowsExecutablePath(candidate);
      if (directBinary) {
        const directExt = path.extname(directBinary).toLowerCase();
        if (WINDOWS_BATCH_EXTENSIONS.has(directExt)) {
          return {
            binary: process.env.ComSpec || 'cmd.exe',
            args: ['/d', '/s', '/c', 'call', directBinary],
            wrapperType: 'cmd-wrapper',
          };
        }

        return {
          binary: directBinary,
          args: [],
          wrapperType: directBinary === fallbackBinary ? null : 'executable-wrapper',
        };
      }
    }

    if (WINDOWS_BATCH_EXTENSIONS.has(ext)) {
      return {
        binary: process.env.ComSpec || 'cmd.exe',
        args: ['/d', '/s', '/c', 'call', fallbackBinary],
        wrapperType: 'cmd-wrapper',
      };
    }

    return { binary: fallbackBinary, args: [], wrapperType: null };
  };

}

export function windowsOpenCodePaths(home: string) {
  const userProfile = process.env.USERPROFILE || home;
  const appData = process.env.APPDATA || '';
  const programData = process.env.ProgramData || 'C:\\ProgramData';

  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';

  return [
    path.join(userProfile, '.opencode', 'bin', 'opencode.exe'),
    path.join(userProfile, '.opencode', 'bin', 'opencode.cmd'),
    path.join(appData, 'npm', 'opencode.cmd'),
    path.join(programFiles, 'nodejs', 'opencode.cmd'),
    path.join(userProfile, 'scoop', 'shims', 'opencode.exe'),
    path.join(userProfile, 'scoop', 'shims', 'opencode.cmd'),
    path.join(programData, 'chocolatey', 'bin', 'opencode.exe'),
    path.join(programData, 'chocolatey', 'bin', 'opencode.cmd'),
    path.join(userProfile, '.bun', 'bin', 'opencode.exe'),
    path.join(userProfile, '.bun', 'bin', 'opencode.cmd'),
  ].filter(Boolean);
}

export function windowsGitBinary(searchPathFor: (name: string) => string | null, isExecutable: (file: string) => boolean) {
  const candidates: string[] = [];
  const normalizeGitCandidate = (candidate: string | null) => {
    if (candidate === null) {
      return '';
    }
    const trimmed = candidate.trim();
    if (!trimmed) {
      return '';
    }
    const ext = path.extname(trimmed).toLowerCase();
    if (ext === '.cmd' || ext === '.bat' || ext === '.com') {
      const exeCandidate = trimmed.slice(0, -ext.length) + '.exe';
      if (isExecutable(exeCandidate)) {
        return exeCandidate;
      }
    }
    return trimmed;
  };

  const pathCandidate = normalizeGitCandidate(searchPathFor('git'));
  if (pathCandidate && isExecutable(pathCandidate)) {
    candidates.push(pathCandidate);
  }

  const pathExeCandidate = normalizeGitCandidate(searchPathFor('git.exe'));
  if (pathExeCandidate && isExecutable(pathExeCandidate)) {
    candidates.push(pathExeCandidate);
  }

  const programRoots = [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LocalAppData,
  ]
    .map((value) => value?.trim() ?? '')
    .filter(Boolean);
  for (const root of programRoots) {
    const installCandidates = [
      path.join(root, 'Git', 'cmd', 'git.exe'),
      path.join(root, 'Git', 'bin', 'git.exe'),
      path.join(root, 'Git', 'mingw64', 'bin', 'git.exe'),
      path.join(root, 'Programs', 'Git', 'cmd', 'git.exe'),
      path.join(root, 'Programs', 'Git', 'bin', 'git.exe'),
    ];
    for (const candidate of installCandidates) {
      const normalized = normalizeGitCandidate(candidate);
      if (normalized && isExecutable(normalized)) {
        candidates.push(normalized);
      }
    }
  }

  const preferredExe = candidates.find((candidate) => candidate.toLowerCase().endsWith('.exe'));
  return preferredExe || candidates[0] || 'git.exe';
}
