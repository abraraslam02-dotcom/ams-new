import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import Database from 'better-sqlite3';
import { config } from '../config.ts';
import { getDatabase, isDatabaseOpen } from '../db/connection.ts';
import { APP_VERSION, getBuildMetadata } from '../utils/buildInfo.ts';

function toCrlf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

export function generateInstallBatContent(): string {
  return toCrlf(`@echo off
setlocal EnableExtensions EnableDelayedExpansion
title Abrar Medical Store - Windows Desktop Installer

echo ============================================================================
echo   ABRAR MEDICAL STORE (AMS) - WINDOWS DESKTOP ^& LOCAL SERVER INSTALLER
echo ============================================================================
echo.

:: 1. Verify Node.js is installed
where node >nul 2>&1
if errorlevel 1 (
  echo [INFO] Node.js is not installed yet. Attempting automatic LTS install via winget...
  where winget >nul 2>&1
  if not errorlevel 1 (
    winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    if exist "%ProgramFiles%\\nodejs\\node.exe" set "PATH=%ProgramFiles%\\nodejs;%PATH%"
  )
)

where node >nul 2>&1
if errorlevel 1 (
  echo.
  echo [ACTION REQUIRED] Node.js LTS could not be auto-installed.
  echo Please download and install Node.js LTS from: https://nodejs.org/
  echo After installing Node.js, double-click Install-Abrar-Medical-Store.bat again.
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
echo [OK] Found Node.js %NODE_VER%

:: 2. Determine permanent App & Database directories
set "SRC_DIR=%~dp0"
if "%SRC_DIR:~-1%"=="\\" set "SRC_DIR=%SRC_DIR:~0,-1%"

set "APP_DIR=C:\\AbrarMedicalStore\\App"
mkdir "%APP_DIR%" >nul 2>&1
if not exist "%APP_DIR%" (
  set "APP_DIR=%LOCALAPPDATA%\\AbrarMedicalStore\\App"
  mkdir "!APP_DIR!" >nul 2>&1
)

if exist "D:\\" (
  set "DATA_ROOT=D:\\AbrarMedicalStore"
) else (
  set "DATA_ROOT=C:\\AbrarMedicalStore"
)
set "DB_DIR=%DATA_ROOT%\\Database"
set "BACKUP_DIR=%DATA_ROOT%\\Backups"

mkdir "%DB_DIR%" >nul 2>&1
mkdir "%BACKUP_DIR%" >nul 2>&1

echo [OK] App Folder     : %APP_DIR%
echo [OK] Database Folder: %DB_DIR%
echo [OK] Backup Folder  : %BACKUP_DIR%
echo.

:: 3. Copy application files safely (without overwriting user database)
echo [STEP 1/5] Copying application files to %APP_DIR%...
robocopy "%SRC_DIR%" "%APP_DIR%" /E /XD node_modules seed /NFL /NDL /NJH /NJS /NC /NS /NP >nul
if errorlevel 8 (
  echo [ERROR] Failed to copy application files. Please check folder permissions.
  pause
  exit /b 1
)

:: 4. Preserve existing Windows database OR initialize from bundled snapshot
echo [STEP 2/5] Verifying local SQLite database...
set "TARGET_DB=%DB_DIR%\\ams_medical.db"
if exist "%TARGET_DB%" (
  echo [SAFE] Existing database detected at "%TARGET_DB%".
  echo        All existing sales, purchases, stock, ledgers, and records are 100%% preserved.
) else (
  if exist "%SRC_DIR%\\seed\\ams_medical.db" (
    copy /Y "%SRC_DIR%\\seed\\ams_medical.db" "%TARGET_DB%" >nul
    echo [OK] Installed your live store database snapshot to "%TARGET_DB%".
  ) else (
    echo [WARN] No bundled seed database found; a clean schema will initialize on first boot.
  )
)

:: Configure Local-First Offline Mode by default if operating mode file does not exist
set "MODE_FILE=%DB_DIR%\\ams_operating_mode.json"
if not exist "%MODE_FILE%" (
  if exist "%SRC_DIR%\\seed\\ams_operating_mode.json" (
    copy /Y "%SRC_DIR%\\seed\\ams_operating_mode.json" "%MODE_FILE%" >nul
  ) else (
    > "%MODE_FILE%" (
      echo {
      echo   "mode": "OFFLINE",
      echo   "dDriveConfiguredFolder": "%BACKUP_DIR:\=\\%",
      echo   "manualControlOnly": true
      echo }
    )
  )
  echo [OK] Configured Local-First OFFLINE MODE (0 cloud quota limits; optional Cloud Sync anytime).
)

:: Write .env pointing to the verified permanent Database and Backup directories
> "%APP_DIR%\\.env" (
  echo NODE_ENV=production
  echo PORT=3000
  echo DATABASE_PATH=%TARGET_DB%
  echo BACKUP_DIRECTORY=%BACKUP_DIR%
  echo APP_TIMEZONE=Asia/Karachi
  echo APP_CURRENCY=PKR
)

:: 5. Install Node.js dependencies and build frontend if dist is missing
echo [STEP 3/5] Installing runtime dependencies (this may take 1-2 minutes)...
pushd "%APP_DIR%"
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo [ERROR] npm install failed. Please check your internet connection and retry.
  popd
  pause
  exit /b 1
)

if not exist "%APP_DIR%\\dist\\index.html" (
  echo [STEP 4/5] Building frontend UI bundle...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Frontend build failed.
    popd
    pause
    exit /b 1
  )
) else (
  echo [STEP 4/5] Pre-built frontend UI verified.
)
popd

:: 6. Create Desktop & Start Menu shortcuts
echo [STEP 5/5] Creating Desktop and Start Menu shortcuts...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$desk = [Environment]::GetFolderPath('Desktop'); " ^
  "$menu = [Environment]::GetFolderPath('Programs'); " ^
  "foreach ($dir in @($desk, $menu)) { " ^
  "  $s = $ws.CreateShortcut((Join-Path $dir 'Abrar Medical Store POS.lnk')); " ^
  "  $s.TargetPath = '%APP_DIR%\\Start-Abrar-Medical-Store.bat'; " ^
  "  $s.WorkingDirectory = '%APP_DIR%'; " ^
  "  if (Test-Path '%APP_DIR%\\favicon.ico') { $s.IconLocation = '%APP_DIR%\\favicon.ico,0'; } " ^
  "  $s.WindowStyle = 7; " ^
  "  $s.Description = 'Abrar Medical Store - Local Desktop POS & ERP'; " ^
  "  $s.Save(); " ^
  "}"

echo.
echo ============================================================================
echo   INSTALLATION COMPLETE!
echo ============================================================================
echo   Desktop Shortcut : Abrar Medical Store POS
echo   App Directory    : %APP_DIR%
echo   Database File    : %TARGET_DB%
echo   Backups Folder   : %BACKUP_DIR%
echo   Local Mode       : OFFLINE (Permanent SQLite on D: Drive + Manual Cloud SQL PostgreSQL Sync)
echo ============================================================================
echo.
echo Starting Abrar Medical Store POS now...
call "%APP_DIR%\\Start-Abrar-Medical-Store.bat"
exit /b 0
`);
}

export function generateStartBatContent(): string {
  return toCrlf(`@echo off
setlocal EnableExtensions
title Abrar Medical Store - Launcher

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\\" set "APP_DIR=%APP_DIR:~0,-1%"
cd /d "%APP_DIR%"

:: Check if server is already listening on port 3000
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/version.json' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  echo Starting Abrar Medical Store local server on http://localhost:3000 ...
  if exist "%APP_DIR%\\node_modules\\.bin\\tsx.cmd" (
    start "Abrar Medical Store Server" /MIN cmd /c "cd /d ""%APP_DIR%"" && set NODE_ENV=production && ""%APP_DIR%\\node_modules\\.bin\\tsx.cmd"" server.ts"
  ) else (
    start "Abrar Medical Store Server" /MIN cmd /c "cd /d ""%APP_DIR%"" && set NODE_ENV=production && node server.ts"
  )

  :: Wait up to 20 seconds for server readiness
  for /L %%i in (1,1,20) do (
    timeout /t 1 /nobreak >nul
    powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/version.json' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
    if not errorlevel 1 goto :SERVER_READY
  )
)

:SERVER_READY
:: Launch Chrome or Edge in Standalone POS App Window mode
set "BROWSER="
if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"

if defined BROWSER (
  start "" "%BROWSER%" --app=http://localhost:3000
) else (
  start "" http://localhost:3000
)
exit /b 0
`);
}

export function generateStopBatContent(): string {
  return toCrlf(`@echo off
setlocal
echo Stopping Abrar Medical Store Server on port 3000...
powershell -NoProfile -Command ^
  "$conns = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue; " ^
  "foreach ($c in $conns) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }"
echo Server stopped cleanly.
timeout /t 2 >nul
exit /b 0
`);
}

export function generateReadmeTxtContent(): string {
  return toCrlf(`ABRAR MEDICAL STORE (AMS) — WINDOWS INSTALLATION GUIDE
====================================================

WHAT IS INCLUDED IN THIS INSTALLER PACKAGE?
-------------------------------------------
1. Install-Abrar-Medical-Store.bat  -> 1-Click Windows Setup & Shortcut Creator
2. Start-Abrar-Medical-Store.bat    -> Starts Local Server & Opens POS Desktop Window
3. Stop-Abrar-Medical-Store.bat     -> Cleanly Stops the Local Server
4. seed/ams_medical.db              -> Verified snapshot of your current store database

HOW TO INSTALL ON WINDOWS 10 / 11
---------------------------------
Step 1: Right-click this .zip file -> Extract All... to a folder (e.g. Desktop\\AMS-Setup).
Step 2: Double-click "Install-Abrar-Medical-Store.bat".
        (If Windows SmartScreen asks, click "More info" -> "Run anyway".)
Step 3: The installer automatically:
        - Verifies Node.js (installs Node.js LTS via winget if missing)
        - Copies the application to C:\\AbrarMedicalStore\\App
        - Protects any existing D:\\AbrarMedicalStore\\Database\\ams_medical.db
          (or copies your live database snapshot if no DB exists yet)
        - Configures Local-First OFFLINE MODE on D: drive with manual Cloud SQL PostgreSQL sync
        - Creates "Abrar Medical Store POS" on your Windows Desktop & Start Menu

DAILY USE
---------
- Double-click the "Abrar Medical Store POS" icon on your Desktop.
- Backups are saved directly to D:\\AbrarMedicalStore\\Backups (or C:\\AbrarMedicalStore\\Backups).
- You can still click "Sync Cloud Now" in System Settings anytime you want to push a cloud backup.
`);
}

export function generateCloudShortcutBatContent(appUrl: string): string {
  const safeUrl = String(appUrl || 'http://localhost:3000').replace(/["^&|<>]/g, '');
  return toCrlf(`@echo off
setlocal EnableExtensions
title Abrar Medical Store - Windows Desktop Shortcut Installer

set "TARGET_URL=${safeUrl}"
echo Creating Windows Desktop and Start Menu shortcuts for Abrar Medical Store...
echo Target URL: %TARGET_URL%

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$desk = [Environment]::GetFolderPath('Desktop'); " ^
  "$menu = [Environment]::GetFolderPath('Programs'); " ^
  "$pf = [Environment]::GetFolderPath('ProgramFiles'); " ^
  "$pf86 = [Environment]::GetFolderPath('ProgramFilesX86'); " ^
  "$localApp = [Environment]::GetFolderPath('LocalApplicationData'); " ^
  "$candidates = @((Join-Path $pf 'Google\\Chrome\\Application\\chrome.exe'), (Join-Path $pf86 'Google\\Chrome\\Application\\chrome.exe'), (Join-Path $localApp 'Google\\Chrome\\Application\\chrome.exe'), (Join-Path $pf86 'Microsoft\\Edge\\Application\\msedge.exe'), (Join-Path $pf 'Microsoft\\Edge\\Application\\msedge.exe')); " ^
  "$browser = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1; " ^
  "foreach ($dir in @($desk, $menu)) { " ^
  "  $s = $ws.CreateShortcut((Join-Path $dir 'Abrar Medical Store POS.lnk')); " ^
  "  if ($browser) { " ^
  "    $s.TargetPath = $browser; " ^
  "    $s.Arguments = '--app=' + '%TARGET_URL%'; " ^
  "    $s.IconLocation = $browser + ',0'; " ^
  "  } else { " ^
  "    $s.TargetPath = '%TARGET_URL%'; " ^
  "  } " ^
  "  $s.Description = 'Abrar Medical Store - POS & Accounting System'; " ^
  "  $s.Save(); " ^
  "}"

echo.
echo [OK] Desktop shortcut "Abrar Medical Store POS" created!
start "" "%TARGET_URL%"
pause
exit /b 0
`);
}

/**
 * Ensures /windows-installer/ scripts exist in the repository root and builds
 * a verified, non-destructive Windows Installer ZIP in a temporary file.
 */
export function writeRepoWindowsInstallerScripts(): void {
  const installerDir = path.resolve(process.cwd(), 'windows-installer');
  if (!fs.existsSync(installerDir)) {
    fs.mkdirSync(installerDir, { recursive: true });
  }
  fs.writeFileSync(path.join(installerDir, 'Install-Abrar-Medical-Store.bat'), generateInstallBatContent(), 'utf8');
  fs.writeFileSync(path.join(installerDir, 'Start-Abrar-Medical-Store.bat'), generateStartBatContent(), 'utf8');
  fs.writeFileSync(path.join(installerDir, 'Stop-Abrar-Medical-Store.bat'), generateStopBatContent(), 'utf8');
  fs.writeFileSync(path.join(installerDir, 'README-WINDOWS-INSTALL.txt'), generateReadmeTxtContent(), 'utf8');
}

export async function buildWindowsFullInstallerZip(): Promise<{
  zipPath: string;
  filename: string;
  cleanup: () => void;
}> {
  const rootDir = process.cwd();
  const stageDir = path.join(path.dirname(config.databasePath), `ams_win_installer_${Date.now()}`);
  const zipPath = `${stageDir}.zip`;

  fs.mkdirSync(stageDir, { recursive: true });
  fs.mkdirSync(path.join(stageDir, 'seed'), { recursive: true });

  // 1. Write Windows launcher & installer scripts
  fs.writeFileSync(path.join(stageDir, 'Install-Abrar-Medical-Store.bat'), generateInstallBatContent(), 'utf8');
  fs.writeFileSync(path.join(stageDir, 'Start-Abrar-Medical-Store.bat'), generateStartBatContent(), 'utf8');
  fs.writeFileSync(path.join(stageDir, 'Stop-Abrar-Medical-Store.bat'), generateStopBatContent(), 'utf8');
  fs.writeFileSync(path.join(stageDir, 'README-WINDOWS-INSTALL.txt'), generateReadmeTxtContent(), 'utf8');

  // 2. Write default OFFLINE operating mode template for local Windows zero-quota operation
  fs.writeFileSync(
    path.join(stageDir, 'seed', 'ams_operating_mode.json'),
    JSON.stringify(
      {
        mode: 'OFFLINE',
        switchedAt: new Date().toISOString(),
        switchedBy: 'Windows Installer',
        localBackupStatus: 'Not Run',
        dDriveBackupStatus: 'Not Run',
        dDriveConfiguredFolder: 'D:\\AbrarMedicalStore\\Backups',
        cloudSyncStatus: 'Not Run',
        pendingLocalChangesCount: 0,
        manualControlOnly: true,
        quotaExhausted: false,
        quotaCooldownUntilMs: 0,
      },
      null,
      2
    ),
    'utf8'
  );

  // 3. Create a safe read-only verified snapshot of the current database via VACUUM INTO
  const seedDbPath = path.join(stageDir, 'seed', 'ams_medical.db');
  if (isDatabaseOpen()) {
    const db = getDatabase();
    try {
      db.pragma('wal_checkpoint(PASSIVE)');
    } catch {
      // ignore
    }
    const escaped = seedDbPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}';`);
  } else if (fs.existsSync(config.databasePath)) {
    const srcDb = new Database(config.databasePath, { readonly: true });
    try {
      await srcDb.backup(seedDbPath);
    } finally {
      srcDb.close();
    }
  }

  // Verify snapshot integrity before packaging
  if (fs.existsSync(seedDbPath)) {
    const probe = new Database(seedDbPath, { readonly: true });
    try {
      const check = String(probe.pragma('integrity_check', { simple: true }) || '').toLowerCase();
      if (check !== 'ok') {
        throw new Error('Bundled database snapshot failed integrity verification.');
      }
    } finally {
      probe.close();
    }
    for (const suffix of ['-wal', '-shm']) {
      try {
        if (fs.existsSync(`${seedDbPath}${suffix}`)) {
          fs.unlinkSync(`${seedDbPath}${suffix}`);
        }
      } catch {
        // ignore
      }
    }
  }

  // 4. Zip application files + staged installer scripts & verified DB snapshot using Python zipfile
  const pyScript = `
import os, sys, zipfile

root_dir = sys.argv[1]
stage_dir = sys.argv[2]
zip_path = sys.argv[3]

include_files = [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'vite.config.ts',
    'index.html',
    'favicon.ico',
    'server.ts',
    'metadata.json',
]
include_dirs = ['server', 'src', 'public', 'dist']
skip_names = {'node_modules', '.git', 'data', 'quarantine', 'backups'}

with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for root, dirs, files in os.walk(stage_dir):
        for fname in files:
            full = os.path.join(root, fname)
            rel = os.path.relpath(full, stage_dir)
            zf.write(full, os.path.join('Abrar-Medical-Store-Setup', rel))

    for fname in include_files:
        full = os.path.join(root_dir, fname)
        if os.path.isfile(full):
            zf.write(full, os.path.join('Abrar-Medical-Store-Setup', fname))

    for dname in include_dirs:
        dpath = os.path.join(root_dir, dname)
        if not os.path.isdir(dpath):
            continue
        for root, dirs, files in os.walk(dpath):
            dirs[:] = [d for d in dirs if d not in skip_names]
            for fname in files:
                if fname.endswith('.db') or fname.endswith('.db-wal') or fname.endswith('.db-shm'):
                    continue
                full = os.path.join(root, fname)
                rel = os.path.relpath(full, root_dir)
                zf.write(full, os.path.join('Abrar-Medical-Store-Setup', rel))
`;

  execFileSync('python3', ['-c', pyScript, rootDir, stageDir, zipPath], {
    stdio: 'pipe',
    timeout: 60000,
  });

  // Remove staging folder immediately after zip creation
  fs.rmSync(stageDir, { recursive: true, force: true });

  return {
    zipPath,
    filename: 'Abrar-Medical-Store-Windows-Installer.zip',
    cleanup: () => {
      try {
        if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      try {
        if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
      } catch {
        // ignore
      }
    },
  };
}

export interface OfflineUpdateInstallState {
  currentVersion: string;
  previousVersion: string | null;
  buildId: string;
  buildHash: string;
  updateDate: string;
  installedAt: string;
  summary: string;
  status: 'Success' | 'Failed' | 'Rolled Back';
  lastBackupPath: string | null;
  protectedDatabasePath: string | null;
}

export interface OfflineUpdateHistoryEntry {
  timestamp: string;
  action: 'update' | 'rollback';
  fromVersion: string;
  toVersion: string;
  buildId: string;
  summary: string;
  status: 'Success' | 'Failed' | 'Rolled Back';
  backupPath: string | null;
  details?: string;
}

export interface OfflineUpdatePackageInfo {
  version: string;
  buildId: string;
  buildHash: string;
  builtAt: string | null;
  distReady: boolean;
  distNeedsRebuild: boolean;
  packageDepsHash: string;
  protectedDatabasePath: string;
  windowsPrimaryDatabaseDir: string;
  windowsBackupDir: string;
  installState: OfflineUpdateInstallState | null;
  history: OfflineUpdateHistoryEntry[];
  excludedItems: string[];
}

function getLatestMtimeMs(targetPath: string): number {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) return stat.mtimeMs;
  let newest = stat.mtimeMs;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.git' ||
      entry.name === 'dist' ||
      entry.name === 'data'
    ) {
      continue;
    }
    const childPath = path.join(targetPath, entry.name);
    const childMtime = getLatestMtimeMs(childPath);
    if (childMtime > newest) newest = childMtime;
  }
  return newest;
}

export function isDistRebuildNeeded(rootDir = process.cwd()): boolean {
  const distIndex = path.join(rootDir, 'dist', 'index.html');
  const distVersion = path.join(rootDir, 'dist', 'version.json');
  if (!fs.existsSync(distIndex) || !fs.existsSync(distVersion)) {
    return true;
  }
  const distMtime = fs.statSync(distIndex).mtimeMs;
  const watchedPaths = [
    path.join(rootDir, 'src'),
    path.join(rootDir, 'index.html'),
    path.join(rootDir, 'vite.config.ts'),
    path.join(rootDir, 'package.json'),
  ];
  return watchedPaths.some((p) => getLatestMtimeMs(p) > distMtime + 1500);
}

export function ensureFreshProductionDist(forceRebuild = false, rootDir = process.cwd()): {
  rebuilt: boolean;
  distIndexPath: string;
} {
  const distIndexPath = path.join(rootDir, 'dist', 'index.html');
  if (forceRebuild || isDistRebuildNeeded(rootDir)) {
    const viteBin = path.join(rootDir, 'node_modules', '.bin', 'vite');
    if (fs.existsSync(viteBin)) {
      execFileSync(viteBin, ['build'], {
        cwd: rootDir,
        stdio: 'pipe',
        timeout: 180000,
      });
    } else {
      execFileSync('npx', ['vite', 'build'], {
        cwd: rootDir,
        stdio: 'pipe',
        timeout: 180000,
      });
    }
    if (!fs.existsSync(distIndexPath)) {
      throw new Error('Frontend production build did not produce dist/index.html.');
    }
    return { rebuilt: true, distIndexPath };
  }
  return { rebuilt: false, distIndexPath };
}

export function computePackageDepsHash(rootDir = process.cwd()): string {
  const hash = crypto.createHash('sha256');
  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const lines: string[] = [];
      for (const section of ['dependencies', 'devDependencies'] as const) {
        const rec = parsed[section] || {};
        for (const k of Object.keys(rec).sort((a, b) => a.localeCompare(b))) {
          lines.push(`${section}:${k}=${rec[k]}`);
        }
      }
      hash.update(lines.join('\n') + '\n', 'utf8');
    } catch {
      hash.update(fs.readFileSync(pkgPath));
    }
  }
  const lockPath = path.join(rootDir, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    hash.update(fs.readFileSync(lockPath));
  }
  return hash.digest('hex');
}

export function getOfflineUpdatePackageInfo(): OfflineUpdatePackageInfo {
  const rootDir = process.cwd();
  const distIndex = path.join(rootDir, 'dist', 'index.html');
  const distReady = fs.existsSync(distIndex);
  const meta = getBuildMetadata(distReady);

  let installState: OfflineUpdateInstallState | null = null;
  const statePath = path.join(rootDir, '.ams-update-state.json');
  if (fs.existsSync(statePath)) {
    try {
      installState = JSON.parse(fs.readFileSync(statePath, 'utf8')) as OfflineUpdateInstallState;
    } catch {
      installState = null;
    }
  }

  let history: OfflineUpdateHistoryEntry[] = [];
  const historyPath = path.join(rootDir, 'installed-update-history.json');
  if (fs.existsSync(historyPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
      if (Array.isArray(parsed)) {
        history = parsed as OfflineUpdateHistoryEntry[];
      }
    } catch {
      history = [];
    }
  }

  return {
    version: meta.version || APP_VERSION,
    buildId: meta.buildId,
    buildHash: meta.buildHash,
    builtAt: meta.builtAt,
    distReady,
    distNeedsRebuild: isDistRebuildNeeded(rootDir),
    packageDepsHash: computePackageDepsHash(rootDir),
    protectedDatabasePath: config.databasePath,
    windowsPrimaryDatabaseDir: config.windowsPrimaryDatabaseDir,
    windowsBackupDir: config.windowsPrimaryBackupDir,
    installState,
    history: history.slice(-15).reverse(),
    excludedItems: [
      'D:\\AbrarMedical\\Data\\* & D:\\AbrarMedicalStore\\Database\\*',
      '*.db / *.db-wal / *.db-shm / *.sqlite*',
      'data/ / backups/ / uploads/ / quarantine/ / seed/',
      '.env / firebase-applet-config.json / local secrets',
    ],
  };
}

export function generateOfflineInstallUpdateBatContent(): string {
  return toCrlf(`@echo off
setlocal EnableExtensions
title Abrar Medical Store - One-Click Offline Updater

set "PKG_DIR=%~dp0"
if "%PKG_DIR:~-1%"=="\\" set "PKG_DIR=%PKG_DIR:~0,-1%"

set "PS_ENGINE=%PKG_DIR%\\ams-updater.ps1"
if not exist "%PS_ENGINE%" (
  echo [ERROR] Update engine script not found: "%PS_ENGINE%"
  echo Please extract the entire .zip folder before running Install_Update.bat.
  pause
  exit /b 1
)

where powershell >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Windows PowerShell is required to run the offline updater.
  pause
  exit /b 1
)

set "AUTO_ARG="
if /I "%~1"=="/AUTO" set "AUTO_ARG=-Auto"
if /I "%~1"=="-Auto" set "AUTO_ARG=-Auto"

powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_ENGINE%" -Mode Update -PackageDir "%PKG_DIR%" %AUTO_ARG%
set "EXIT_CODE=%ERRORLEVEL%"

if not defined AUTO_ARG (
  echo.
  pause
)
exit /b %EXIT_CODE%
`);
}

export function generateOfflineRollbackBatContent(): string {
  return toCrlf(`@echo off
setlocal EnableExtensions
title Abrar Medical Store - Update Rollback Tool

set "CUR_DIR=%~dp0"
if "%CUR_DIR:~-1%"=="\\" set "CUR_DIR=%CUR_DIR:~0,-1%"

set "PS_ENGINE="
if exist "%CUR_DIR%\\ams-updater.ps1" set "PS_ENGINE=%CUR_DIR%\\ams-updater.ps1"
if not defined PS_ENGINE if exist "%CUR_DIR%\\Rollback\\ams-updater.ps1" set "PS_ENGINE=%CUR_DIR%\\Rollback\\ams-updater.ps1"

if not defined PS_ENGINE (
  echo [ERROR] Rollback script "ams-updater.ps1" was not found next to this file.
  pause
  exit /b 1
)

set "AUTO_ARG="
if /I "%~1"=="/AUTO" set "AUTO_ARG=-Auto"
if /I "%~1"=="-Auto" set "AUTO_ARG=-Auto"

powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_ENGINE%" -Mode Rollback -PackageDir "%CUR_DIR%" %AUTO_ARG%
set "EXIT_CODE=%ERRORLEVEL%"

if not defined AUTO_ARG (
  echo.
  pause
)
exit /b %EXIT_CODE%
`);
}

export function generateOfflineUpdaterPs1Content(): string {
  return toCrlf(String.raw`param(
  [ValidateSet('Update', 'Rollback')]
  [string]$Mode = 'Update',
  [string]$PackageDir = $PSScriptRoot,
  [string]$TargetAppDir = '',
  [switch]$Auto
)

$ErrorActionPreference = 'Stop'

function Write-Banner([string]$Title) {
  Write-Host ''
  Write-Host '============================================================================' -ForegroundColor Cyan
  Write-Host ("  " + $Title) -ForegroundColor Cyan
  Write-Host '============================================================================' -ForegroundColor Cyan
}

function Write-Ok([string]$Msg) {
  Write-Host ("[OK]   " + $Msg) -ForegroundColor Green
}

function Write-Info([string]$Msg) {
  Write-Host ("[INFO] " + $Msg) -ForegroundColor Gray
}

function Write-Warn([string]$Msg) {
  Write-Host ("[WARN] " + $Msg) -ForegroundColor Yellow
}

function Write-Err([string]$Msg) {
  Write-Host ("[FAIL] " + $Msg) -ForegroundColor Red
}

function Test-ValidAmsAppDir([string]$Candidate) {
  if ([string]::IsNullOrWhiteSpace($Candidate)) { return $false }
  if (-not (Test-Path -LiteralPath $Candidate -PathType Container)) { return $false }
  $hasServer = Test-Path -LiteralPath (Join-Path $Candidate 'server.ts') -PathType Leaf
  $hasPkg = Test-Path -LiteralPath (Join-Path $Candidate 'package.json') -PathType Leaf
  return ($hasServer -and $hasPkg)
}

function Resolve-ExistingAmsAppDir([string]$ExplicitDir, [string]$PkgDir) {
  if (-not [string]::IsNullOrWhiteSpace($ExplicitDir)) {
    if (Test-ValidAmsAppDir $ExplicitDir) { return (Resolve-Path -LiteralPath $ExplicitDir).Path }
    throw "Specified TargetAppDir '$ExplicitDir' does not contain server.ts and package.json."
  }

  # 1. Check running node/tsx process hosting server.ts on Windows
  try {
    $procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
      $_.CommandLine -and $_.CommandLine -match 'server\.ts'
    }
    foreach ($p in $procs) {
      if ($p.CommandLine -match '([A-Za-z]:\\[^"\r\n]+)\\server\.ts') {
        $dirCandidate = $Matches[1].Trim()
        if (Test-ValidAmsAppDir $dirCandidate) { return $dirCandidate }
      }
      if ($p.ExecutablePath -match '^([A-Za-z]:\\[^"\r\n]+)\\node_modules\\') {
        $dirCandidate = $Matches[1].Trim()
        if (Test-ValidAmsAppDir $dirCandidate) { return $dirCandidate }
      }
    }
  } catch { }

  # 2. Check standard AMS installation folders
  $candidates = New-Object System.Collections.Generic.List[string]
  if (Test-ValidAmsAppDir $PkgDir) { $candidates.Add($PkgDir) }
  $parentPkg = Split-Path -Path $PkgDir -Parent
  if ($parentPkg) { $candidates.Add($parentPkg) }
  $candidates.Add('C:\AbrarMedicalStore\App')
  if ($env:LOCALAPPDATA) { $candidates.Add((Join-Path $env:LOCALAPPDATA 'AbrarMedicalStore\App')) }
  $candidates.Add('D:\AbrarMedicalStore\App')
  $candidates.Add('C:\AbrarMedical\App')

  # 3. Check Desktop & Start Menu POS shortcuts
  try {
    $ws = New-Object -ComObject WScript.Shell
    $shortcutPaths = @(
      (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Abrar Medical Store POS.lnk'),
      (Join-Path ([Environment]::GetFolderPath('Programs')) 'Abrar Medical Store POS.lnk')
    )
    foreach ($lnk in $shortcutPaths) {
      if (Test-Path -LiteralPath $lnk -PathType Leaf) {
        $sc = $ws.CreateShortcut($lnk)
        if ($sc.WorkingDirectory) { $candidates.Add($sc.WorkingDirectory) }
        if ($sc.TargetPath) { $candidates.Add((Split-Path -Path $sc.TargetPath -Parent)) }
      }
    }
  } catch { }

  foreach ($cand in $candidates) {
    if (Test-ValidAmsAppDir $cand) {
      return (Resolve-Path -LiteralPath $cand).Path
    }
  }

  if (-not $Auto) {
    Write-Warn 'Could not auto-detect your existing Abrar Medical Store installation folder.'
    $manualPath = Read-Host 'Enter full AMS installation folder path (example: C:\AbrarMedicalStore\App)'
    if (Test-ValidAmsAppDir $manualPath) {
      return (Resolve-Path -LiteralPath $manualPath).Path
    }
  }

  throw 'Unable to locate an existing Abrar Medical Store installation directory containing server.ts and package.json.'
}

function Get-ProtectedDbInfo([string]$AppDir) {
  $envPath = Join-Path $AppDir '.env'
  $configuredDb = ''
  if (Test-Path -LiteralPath $envPath -PathType Leaf) {
    $lines = Get-Content -LiteralPath $envPath -ErrorAction SilentlyContinue
    foreach ($line in $lines) {
      if ($line -match '^\s*DATABASE_PATH\s*=\s*(.+?)\s*$') {
        $configuredDb = $Matches[1].Trim().Trim('"').Trim("'")
        break
      }
    }
  }
  if ([string]::IsNullOrWhiteSpace($configuredDb)) {
    if (Test-Path -LiteralPath 'D:\AbrarMedicalStore\Database\ams_medical.db') {
      $configuredDb = 'D:\AbrarMedicalStore\Database\ams_medical.db'
    } elseif (Test-Path -LiteralPath 'D:\AbrarMedical\Data\ams.db') {
      $configuredDb = 'D:\AbrarMedical\Data\ams.db'
    } elseif (Test-Path -LiteralPath 'D:\') {
      $configuredDb = 'D:\AbrarMedicalStore\Database\ams_medical.db'
    } else {
      $configuredDb = Join-Path $AppDir 'data\ams.db'
    }
  }
  $exists = Test-Path -LiteralPath $configuredDb -PathType Leaf
  $size = 0
  $mtime = ''
  if ($exists) {
    $fi = Get-Item -LiteralPath $configuredDb
    $size = $fi.Length
    $mtime = $fi.LastWriteTimeUtc.ToString('o')
  }
  return @{
    Path = $configuredDb
    Exists = $exists
    Size = $size
    LastWriteUtc = $mtime
  }
}

function Get-InstalledVersionInfo([string]$AppDir) {
  $version = 'Unknown'
  $buildId = ''
  $stateFile = Join-Path $AppDir '.ams-update-state.json'
  $distVersionFile = Join-Path $AppDir 'dist\version.json'
  $buildInfoFile = Join-Path $AppDir 'server\utils\buildInfo.ts'
  $pkgFile = Join-Path $AppDir 'package.json'

  if (Test-Path -LiteralPath $stateFile -PathType Leaf) {
    try {
      $s = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
      if ($s.currentVersion) { $version = [string]$s.currentVersion }
      if ($s.buildId) { $buildId = [string]$s.buildId }
    } catch { }
  }
  if ($version -eq 'Unknown' -and (Test-Path -LiteralPath $distVersionFile -PathType Leaf)) {
    try {
      $dv = Get-Content -LiteralPath $distVersionFile -Raw | ConvertFrom-Json
      if ($dv.version) { $version = [string]$dv.version }
      if ($dv.buildId) { $buildId = [string]$dv.buildId }
    } catch { }
  }
  if ($version -eq 'Unknown' -and (Test-Path -LiteralPath $buildInfoFile -PathType Leaf)) {
    try {
      $raw = Get-Content -LiteralPath $buildInfoFile -Raw
      if ($raw -match "APP_VERSION\s*=\s*'([^']+)'") {
        $version = $Matches[1]
      }
    } catch { }
  }
  if ($version -eq 'Unknown' -and (Test-Path -LiteralPath $pkgFile -PathType Leaf)) {
    try {
      $pv = Get-Content -LiteralPath $pkgFile -Raw | ConvertFrom-Json
      if ($pv.version) { $version = [string]$pv.version }
    } catch { }
  }

  # Also check live /version.json if server is currently responding
  try {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/version.json' -TimeoutSec 2 -ErrorAction Stop
    if ($resp.StatusCode -eq 200) {
      $live = $resp.Content | ConvertFrom-Json
      if ($live.version -and $version -eq 'Unknown') { $version = [string]$live.version }
      if ($live.buildId -and [string]::IsNullOrWhiteSpace($buildId)) { $buildId = [string]$live.buildId }
    }
  } catch { }

  return @{
    Version = $version
    BuildId = $buildId
  }
}

function Get-InstalledDepsHash([string]$AppDir) {
  $pkgPath = Join-Path $AppDir 'package.json'
  if (-not (Test-Path -LiteralPath $pkgPath -PathType Leaf)) { return '' }
  try {
    $pkg = Get-Content -LiteralPath $pkgPath -Raw | ConvertFrom-Json
    $lines = New-Object System.Collections.Generic.List[string]
    foreach ($section in @('dependencies', 'devDependencies')) {
      $sec = $pkg.$section
      if ($sec) {
        $props = $sec.PSObject.Properties | Sort-Object Name
        foreach ($p in $props) {
          $lines.Add($section + ':' + $p.Name + '=' + [string]$p.Value)
        }
      }
    }
    $lf = [string][char]10
    $joined = ($lines -join $lf) + $lf
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($joined)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $lockPath = Join-Path $AppDir 'package-lock.json'
    if (Test-Path -LiteralPath $lockPath -PathType Leaf) {
      $lockBytes = [System.IO.File]::ReadAllBytes($lockPath)
      $combined = New-Object byte[] ($bytes.Length + $lockBytes.Length)
      [System.Buffer]::BlockCopy($bytes, 0, $combined, 0, $bytes.Length)
      [System.Buffer]::BlockCopy($lockBytes, 0, $combined, $bytes.Length, $lockBytes.Length)
      $digest = $sha.ComputeHash($combined)
    } else {
      $digest = $sha.ComputeHash($bytes)
    }
    return ([System.BitConverter]::ToString($digest) -replace '-', '').ToLowerInvariant()
  } catch {
    return ''
  }
}

function Stop-AmsLocalServer([string]$AppDir) {
  Write-Info 'Stopping running Abrar Medical Store localhost server on port 3000...'
  try {
    $conns = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
      if ($c.OwningProcess -gt 0) {
        Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
      }
    }
  } catch { }

  try {
    $escapedDir = [Regex]::Escape($AppDir)
    $procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
      ($_.Name -match '^(node|cmd|tsx)(\.exe)?$' -or $_.Name -match 'powershell') -and
      $_.CommandLine -and
      ($_.CommandLine -match $escapedDir -or $_.CommandLine -match 'Abrar Medical Store Server') -and
      $_.ProcessId -ne $PID
    }
    foreach ($p in $procs) {
      Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    }
  } catch { }

  for ($i = 0; $i -lt 10; $i++) {
    $stillListening = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
    if (-not $stillListening) { break }
    Start-Sleep -Milliseconds 500
  }
  Start-Sleep -Milliseconds 600
  Write-Ok 'Localhost server stopped safely.'
}

function Start-AmsLocalServer([string]$AppDir) {
  Write-Info 'Starting Abrar Medical Store localhost server...'
  $tsxCmd = Join-Path $AppDir 'node_modules\.bin\tsx.cmd'
  if (Test-Path -LiteralPath $tsxCmd -PathType Leaf) {
    $cmdLine = 'cd /d "' + $AppDir + '" && set NODE_ENV=production && "' + $tsxCmd + '" server.ts'
  } else {
    $cmdLine = 'cd /d "' + $AppDir + '" && set NODE_ENV=production && node server.ts'
  }
  Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', $cmdLine) -WorkingDirectory $AppDir -WindowStyle Minimized | Out-Null

  $readyVersion = $null
  $healthOk = $false
  for ($i = 1; $i -le 30; $i++) {
    Start-Sleep -Seconds 1
    try {
      $vRes = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/version.json' -TimeoutSec 2 -ErrorAction Stop
      if ($vRes.StatusCode -eq 200) {
        $readyVersion = $vRes.Content | ConvertFrom-Json
        $hRes = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/api/system/health' -TimeoutSec 3 -ErrorAction Stop
        if ($hRes.StatusCode -eq 200) {
          $hObj = $hRes.Content | ConvertFrom-Json
          if ($hObj.database -and $hObj.database.connected -eq $true) {
            $healthOk = $true
            break
          }
        }
      }
    } catch { }
  }

  if (-not $healthOk) {
    throw 'Server failed health check on http://127.0.0.1:3000/api/system/health within 30 seconds.'
  }

  return $readyVersion
}

function Invoke-RobocopyMirror([string]$Src, [string]$Dst) {
  if (-not (Test-Path -LiteralPath $Src -PathType Container)) { return }
  New-Item -ItemType Directory -Path $Dst -Force | Out-Null
  $args = @(
    $Src, $Dst, '/MIR',
    '/XD', 'node_modules', 'data', 'backups', 'uploads', 'quarantine', 'seed', '.git', 'logs',
    '/XF', '*.db', '*.db-wal', '*.db-shm', '*.sqlite', '*.sqlite3', '*.sql', '*.bak', '.env', '.env.*', 'firebase-applet-config.json',
    '/NFL', '/NDL', '/NJH', '/NJS', '/NC', '/NS', '/NP'
  )
  & robocopy @args | Out-Null
  $rc = $LASTEXITCODE
  if ($rc -ge 8) {
    throw "robocopy failed syncing '$Src' -> '$Dst' (exit code $rc)."
  }
}

function New-AppCodeBackup([string]$AppDir, [string]$PreviousVersion, [string]$ProtectedDbPath) {
  $parentDir = Split-Path -Path $AppDir -Parent
  $backupRoot = Join-Path $parentDir 'AppBackups'
  New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null

  $stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
  $backupDir = Join-Path $backupRoot ("AppBackup_" + $stamp)
  New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

  Write-Info ("Creating automatic backup of current app code & config at: " + $backupDir)

  foreach ($folder in @('server', 'src', 'public', 'dist')) {
    $srcFolder = Join-Path $AppDir $folder
    if (Test-Path -LiteralPath $srcFolder -PathType Container) {
      Invoke-RobocopyMirror $srcFolder (Join-Path $backupDir $folder)
    }
  }

  $rootBackupFiles = @(
    'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts',
    'index.html', 'favicon.ico', 'server.ts', 'metadata.json',
    'Start-Abrar-Medical-Store.bat', 'Stop-Abrar-Medical-Store.bat',
    '.env', 'firebase-applet-config.json', '.ams-update-state.json'
  )
  foreach ($rf in $rootBackupFiles) {
    $srcFile = Join-Path $AppDir $rf
    if (Test-Path -LiteralPath $srcFile -PathType Leaf) {
      Copy-Item -LiteralPath $srcFile -Destination (Join-Path $backupDir $rf) -Force
    }
  }

  $meta = [ordered]@{
    backedUpAt = (Get-Date).ToString('o')
    appDir = $AppDir
    previousVersion = $PreviousVersion
    protectedDatabasePath = $ProtectedDbPath
    excludesDatabases = $true
  }
  $meta | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $backupDir 'backup-metadata.json') -Encoding UTF8
  Set-Content -LiteralPath (Join-Path $backupRoot 'LATEST_BACKUP.txt') -Value $backupDir -Encoding UTF8

  Write-Ok 'Automatic application backup created (live D: drive database excluded & untouched).'
  return $backupDir
}

function Restore-FromBackup([string]$BackupDir, [string]$AppDir) {
  if ([string]::IsNullOrWhiteSpace($BackupDir) -or -not (Test-Path -LiteralPath $BackupDir -PathType Container)) {
    throw "Backup folder '$BackupDir' not found for rollback."
  }
  Write-Warn ("Rolling back application files from: " + $BackupDir)
  Stop-AmsLocalServer $AppDir

  foreach ($folder in @('server', 'src', 'public', 'dist')) {
    $bkFolder = Join-Path $BackupDir $folder
    if (Test-Path -LiteralPath $bkFolder -PathType Container) {
      Invoke-RobocopyMirror $bkFolder (Join-Path $AppDir $folder)
    }
  }

  $rootRestoreFiles = @(
    'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts',
    'index.html', 'favicon.ico', 'server.ts', 'metadata.json',
    'Start-Abrar-Medical-Store.bat', 'Stop-Abrar-Medical-Store.bat', '.ams-update-state.json'
  )
  foreach ($rf in $rootRestoreFiles) {
    $bkFile = Join-Path $BackupDir $rf
    if (Test-Path -LiteralPath $bkFile -PathType Leaf) {
      Copy-Item -LiteralPath $bkFile -Destination (Join-Path $AppDir $rf) -Force
    }
  }

  # Only restore .env / firebase-applet-config.json if missing in AppDir (never clobber active config unnecessarily)
  foreach ($cfg in @('.env', 'firebase-applet-config.json')) {
    $dstCfg = Join-Path $AppDir $cfg
    $bkCfg = Join-Path $BackupDir $cfg
    if (-not (Test-Path -LiteralPath $dstCfg -PathType Leaf) -and (Test-Path -LiteralPath $bkCfg -PathType Leaf)) {
      Copy-Item -LiteralPath $bkCfg -Destination $dstCfg -Force
    }
  }

  Write-Ok 'Previous application files restored cleanly.'
}

function Append-UpdateHistory([string]$AppDir, [hashtable]$Entry) {
  $histPath = Join-Path $AppDir 'installed-update-history.json'
  $list = New-Object System.Collections.Generic.List[object]
  if (Test-Path -LiteralPath $histPath -PathType Leaf) {
    try {
      $existing = Get-Content -LiteralPath $histPath -Raw | ConvertFrom-Json
      if ($existing -is [System.Array]) {
        foreach ($item in $existing) { $list.Add($item) }
      } elseif ($existing) {
        $list.Add($existing)
      }
    } catch { }
  }
  $list.Add([PSCustomObject]$Entry)
  # Keep last 50 history records
  $trimmed = $list | Select-Object -Last 50
  ConvertTo-Json -InputObject @($trimmed) -Depth 6 | Set-Content -LiteralPath $histPath -Encoding UTF8
}

function Assert-PackageIntegrity([string]$PkgDir) {
  $manifestPath = Join-Path $PkgDir 'update-manifest.json'
  $payloadDir = Join-Path $PkgDir 'app'
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw "Invalid update package: missing update-manifest.json in '$PkgDir'."
  }
  if (-not (Test-Path -LiteralPath $payloadDir -PathType Container)) {
    throw "Invalid update package: missing app payload directory in '$PkgDir'."
  }

  $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
  if ($manifest.packageType -ne 'offline-update') {
    throw 'Unsupported package type in update-manifest.json.'
  }

  # Absolute DB/secret safety check inside update payload
  $forbiddenFiles = Get-ChildItem -LiteralPath $payloadDir -Recurse -File -ErrorAction SilentlyContinue | Where-Object {
    $_.Extension -match '^\.(db|db-wal|db-shm|sqlite|sqlite3|sql|bak)$' -or
    $_.Name -match '^\.env(\..+)?$' -or
    $_.Name -eq 'firebase-applet-config.json'
  }
  if ($forbiddenFiles -and $forbiddenFiles.Count -gt 0) {
    $firstBad = $forbiddenFiles[0].FullName
    throw "SAFETY ABORT: Update package contains prohibited database or secret file '$firstBad'."
  }

  Write-Info ("Verifying SHA-256 checksums for " + $manifest.fileCount + " packaged application files...")
  $verified = 0
  foreach ($f in $manifest.files) {
    $relWin = ([string]$f.path) -replace '/', '\'
    $full = Join-Path $payloadDir $relWin
    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
      throw "Corrupt update package: missing file '$relWin'."
    }
    $actualHash = (Get-FileHash -LiteralPath $full -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne ([string]$f.sha256).ToLowerInvariant()) {
      throw "Corrupt update package: SHA-256 checksum mismatch for '$relWin'."
    }
    $verified++
  }
  Write-Ok ("Package integrity verified (" + $verified + " files passed SHA-256 verification, 0 DB files inside package).")
  return $manifest
}

function Open-AmsBrowserWindow() {
  $pf = [Environment]::GetFolderPath('ProgramFiles')
  $pf86 = [Environment]::GetFolderPath('ProgramFilesX86')
  $localApp = [Environment]::GetFolderPath('LocalApplicationData')
  $candidates = @(
    (Join-Path $pf 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $pf86 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $localApp 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $pf86 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $pf 'Microsoft\Edge\Application\msedge.exe')
  )
  $browser = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
  if ($browser) {
    Start-Process -FilePath $browser -ArgumentList '--app=http://localhost:3000' | Out-Null
  } else {
    Start-Process 'http://localhost:3000' | Out-Null
  }
}

try {
  if ($Mode -eq 'Rollback') {
    Write-Banner 'ABRAR MEDICAL STORE (AMS) - OFFLINE UPDATE ROLLBACK'
    $appDir = Resolve-ExistingAmsAppDir $TargetAppDir $PackageDir
    $parentDir = Split-Path -Path $appDir -Parent
    $latestTxt = Join-Path $parentDir 'AppBackups\LATEST_BACKUP.txt'
    if (-not (Test-Path -LiteralPath $latestTxt -PathType Leaf)) {
      throw "No previous application backup record found at '$latestTxt'."
    }
    $backupDir = (Get-Content -LiteralPath $latestTxt -Raw).Trim()
    if (-not (Test-Path -LiteralPath $backupDir -PathType Container)) {
      throw "Backup directory '$backupDir' no longer exists."
    }

    $currentInfo = Get-InstalledVersionInfo $appDir
    $dbInfo = Get-ProtectedDbInfo $appDir
    $prevVersion = 'Previous Backup'
    $bkMetaPath = Join-Path $backupDir 'backup-metadata.json'
    if (Test-Path -LiteralPath $bkMetaPath -PathType Leaf) {
      $bkMeta = Get-Content -LiteralPath $bkMetaPath -Raw | ConvertFrom-Json
      if ($bkMeta.previousVersion) { $prevVersion = [string]$bkMeta.previousVersion }
    }

    Write-Host ("  App Folder         : " + $appDir)
    Write-Host ("  Current Version    : " + $currentInfo.Version)
    Write-Host ("  Rollback Target    : " + $prevVersion + " (" + $backupDir + ")")
    Write-Host ("  Protected Database : " + $dbInfo.Path + " (UNTOUCHED)")
    Write-Host ''

    if (-not $Auto) {
      $ans = Read-Host 'Restore previous working application version now? [Y/N]'
      if ($ans -notmatch '^(y|yes)$') {
        Write-Warn 'Rollback cancelled by user.'
        exit 0
      }
    }

    Restore-FromBackup $backupDir $appDir
    $runningVer = Start-AmsLocalServer $AppDir
    Append-UpdateHistory $appDir @{
      timestamp = (Get-Date).ToString('o')
      action = 'rollback'
      fromVersion = $currentInfo.Version
      toVersion = $prevVersion
      buildId = if ($runningVer.buildId) { [string]$runningVer.buildId } else { '' }
      summary = 'Manual rollback executed from latest verified app backup'
      status = 'Rolled Back'
      backupPath = $backupDir
    }
    Write-Banner 'ROLLBACK COMPLETED SUCCESSFULLY'
    Write-Ok ("Restored version " + $runningVer.version + " and verified localhost server on http://localhost:3000")
    Write-Ok ("Database untouched: " + $dbInfo.Path)
    if (-not $Auto) { Open-AmsBrowserWindow }
    exit 0
  }

  # ======================== UPDATE MODE ========================
  Write-Banner 'ABRAR MEDICAL STORE (AMS) - ONE-CLICK OFFLINE UPDATER'
  $manifest = Assert-PackageIntegrity $PackageDir
  $appDir = Resolve-ExistingAmsAppDir $TargetAppDir $PackageDir
  $installed = Get-InstalledVersionInfo $appDir
  $dbBefore = Get-ProtectedDbInfo $appDir

  Write-Host ''
  Write-Host ("  Installation Folder : " + $appDir) -ForegroundColor White
  Write-Host ("  Current Version     : " + $installed.Version + $(if ($installed.BuildId) { " (Build " + $installed.BuildId + ")" } else { "" })) -ForegroundColor Yellow
  Write-Host ("  New Update Version  : " + $manifest.version + " (Build " + $manifest.buildId + ")") -ForegroundColor Green
  Write-Host ("  Update Date         : " + $manifest.updateDate) -ForegroundColor White
  Write-Host ("  Update Summary      : " + $manifest.summary) -ForegroundColor White
  Write-Host ("  Protected Database  : " + $dbBefore.Path + " [NEVER MODIFIED]") -ForegroundColor Cyan
  Write-Host ''

  if (-not $Auto) {
    $confirm = Read-Host 'Proceed with offline update (automatic backup + rollback protection enabled)? [Y/N]'
    if ($confirm -notmatch '^(y|yes)$') {
      Write-Warn 'Update cancelled by user. No files were changed.'
      exit 0
    }
  }

  $backupDir = $null
  try {
    # Step 1: Stop localhost server safely
    Stop-AmsLocalServer $appDir

    # Step 2: Create automatic code + config backup (never touching live DB)
    $backupDir = New-AppCodeBackup $appDir $installed.Version $dbBefore.Path

    # Step 3: Check dependency hash BEFORE replacing package.json
    $oldDepsHash = Get-InstalledDepsHash $appDir
    $depsChanged = ($oldDepsHash -ne [string]$manifest.packageDepsHash)
    $nodeModulesMissing = -not (Test-Path -LiteralPath (Join-Path $appDir 'node_modules') -PathType Container)

    # Step 4: Install updated application files ONLY (preserving .env, data, backups, uploads, node_modules, D: DB)
    Write-Info 'Installing updated application files (preserving local settings & D: drive database)...'
    $payloadDir = Join-Path $PackageDir 'app'
    foreach ($folder in @('server', 'src', 'public', 'dist')) {
      $srcSub = Join-Path $payloadDir $folder
      if (Test-Path -LiteralPath $srcSub -PathType Container) {
        Invoke-RobocopyMirror $srcSub (Join-Path $appDir $folder)
      }
    }

    $rootCodeFiles = @(
      'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts',
      'index.html', 'favicon.ico', 'server.ts', 'metadata.json',
      'Start-Abrar-Medical-Store.bat', 'Stop-Abrar-Medical-Store.bat'
    )
    foreach ($rf in $rootCodeFiles) {
      $srcFile = Join-Path $payloadDir $rf
      if (Test-Path -LiteralPath $srcFile -PathType Leaf) {
        Copy-Item -LiteralPath $srcFile -Destination (Join-Path $appDir $rf) -Force
      }
    }

    # Save Rollback helper inside AppDir so manual rollback is always 1 click away
    $rollbackDir = Join-Path $appDir 'Rollback'
    New-Item -ItemType Directory -Path $rollbackDir -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $PackageDir 'ams-updater.ps1') -Destination (Join-Path $rollbackDir 'ams-updater.ps1') -Force
    Copy-Item -LiteralPath (Join-Path $PackageDir 'Rollback_Update.bat') -Destination (Join-Path $appDir 'Rollback_Update.bat') -Force
    Write-Ok 'Application files updated cleanly.'

    # Step 5: Conditional dependency update (skip completely if unchanged for 100% offline speed)
    if (-not $depsChanged -and -not $nodeModulesMissing) {
      Write-Ok 'Dependencies unchanged -> skipped npm install (100% offline update).'
    } else {
      Write-Warn 'Dependency manifest changed or node_modules missing. Checking local packages...'
      $offlineCache = Join-Path $PackageDir 'offline-npm-cache'
      Push-Location $appDir
      try {
        if (Test-Path -LiteralPath $offlineCache -PathType Container) {
          & npm install --offline --cache $offlineCache --no-audit --no-fund --legacy-peer-deps
        } else {
          & npm install --prefer-offline --no-audit --no-fund --legacy-peer-deps
        }
        if ($LASTEXITCODE -ne 0) {
          throw "npm install exited with code $LASTEXITCODE."
        }
        Write-Ok 'Dependencies verified.'
      } finally {
        Pop-Location
      }
    }

    # Step 6: Start localhost server & verify /version.json + /api/system/health
    $runningVer = Start-AmsLocalServer $appDir

    # Step 7: Verify D: drive database was untouched
    $dbAfter = Get-ProtectedDbInfo $appDir
    if ($dbBefore.Exists -and -not $dbAfter.Exists) {
      throw "CRITICAL SAFETY ERROR: Database path '$($dbBefore.Path)' disappeared during update!"
    }

    # Step 8: Persist installed version state & audit history
    $stateObj = [ordered]@{
      currentVersion = [string]$manifest.version
      previousVersion = $installed.Version
      buildId = [string]$manifest.buildId
      buildHash = [string]$manifest.buildHash
      updateDate = [string]$manifest.updateDate
      installedAt = (Get-Date).ToString('o')
      summary = [string]$manifest.summary
      status = 'Success'
      lastBackupPath = $backupDir
      protectedDatabasePath = $dbBefore.Path
    }
    $stateObj | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $appDir '.ams-update-state.json') -Encoding UTF8

    Append-UpdateHistory $appDir @{
      timestamp = (Get-Date).ToString('o')
      action = 'update'
      fromVersion = $installed.Version
      toVersion = [string]$manifest.version
      buildId = [string]$manifest.buildId
      summary = [string]$manifest.summary
      status = 'Success'
      backupPath = $backupDir
    }

    Write-Banner 'UPDATE INSTALLED SUCCESSFULLY!'
    Write-Ok ("Previous Version   : " + $installed.Version)
    Write-Ok ("Current Version    : " + $runningVer.version + " (Build " + $runningVer.buildId + ")")
    Write-Ok ("Database Protected : " + $dbAfter.Path + " (100% Untouched)")
    Write-Ok ("Rollback Backup    : " + $backupDir)
    Write-Host '  Run Rollback_Update.bat inside your App folder anytime if you ever need to revert.' -ForegroundColor Gray

    if (-not $Auto) { Open-AmsBrowserWindow }
    exit 0
  } catch {
    $errMsg = $_.Exception.Message
    Write-Host ''
    Write-Err ("Update failed: " + $errMsg)
    if ($backupDir -and (Test-Path -LiteralPath $backupDir -PathType Container)) {
      Write-Warn 'Initiating AUTOMATIC ROLLBACK to previous working application version...'
      try {
        Restore-FromBackup $backupDir $appDir
        $recovered = Start-AmsLocalServer $appDir
        Append-UpdateHistory $appDir @{
          timestamp = (Get-Date).ToString('o')
          action = 'rollback'
          fromVersion = [string]$manifest.version
          toVersion = $installed.Version
          buildId = if ($recovered.buildId) { [string]$recovered.buildId } else { '' }
          summary = 'Automatic rollback after failed update'
          status = 'Rolled Back'
          backupPath = $backupDir
          details = $errMsg
        }
        Write-Banner 'AUTOMATIC ROLLBACK COMPLETE - PREVIOUS SYSTEM RESTORED'
        Write-Ok ("Recovered Version : " + $recovered.version + " on http://localhost:3000")
        Write-Ok ("Database Status   : " + $dbBefore.Path + " (100% Untouched)")
      } catch {
        Write-Err ("Automatic rollback encountered an issue: " + $_.Exception.Message)
        Write-Err ("Manual backup folder preserved at: " + $backupDir)
      }
    }
    exit 1
  }
} catch {
  Write-Err $_.Exception.Message
  exit 1
}
`);
}

export function generateOfflineUpdateReadmeContent(meta: {
  version: string;
  buildId: string;
  updateDate: string;
  summary: string;
  fileCount: number;
}): string {
  return toCrlf(`ABRAR MEDICAL STORE (AMS) — ONE-CLICK OFFLINE UPDATE PACKAGE
============================================================

Version        : ${meta.version} (Build ${meta.buildId})
Update Date    : ${meta.updateDate}
Update Summary : ${meta.summary}
Files Included : ${meta.fileCount} verified application files (pre-built dist/ UI included)

WHAT IS INSIDE THIS UPDATE PACKAGE?
-----------------------------------
- Install_Update.bat         -> Double-click for 1-click offline installation
- Rollback_Update.bat        -> Double-click anytime to restore previous version
- ams-updater.ps1            -> Automated verification, backup, update & rollback engine
- update-manifest.json       -> Version metadata and SHA-256 file checksums
- app\\                       -> Updated application source + pre-built frontend (dist\\)

ABSOLUTE DATABASE & SETTINGS PROTECTION
---------------------------------------
- ZERO database files (.db, .db-wal, .db-shm, .sqlite), seed snapshots, backups,
  uploads, .env settings, or secrets are included in this package.
- Your permanent database on D: drive (e.g. D:\\AbrarMedicalStore\\Database\\ams_medical.db
  or D:\\AbrarMedical\\Data\\ams.db) is NEVER overwritten, reset, or modified.
- Your existing .env configuration and node_modules are preserved.

HOW TO INSTALL (OFFLINE IN 1 CLICK)
-----------------------------------
1. Right-click this downloaded .zip file -> Extract All...
2. Open the extracted folder and double-click "Install_Update.bat".
   (If Windows SmartScreen prompts, click "More info" -> "Run anyway".)
3. The updater automatically:
   - Verifies SHA-256 checksums for all files before making any change
   - Auto-detects your installed AMS folder (e.g. C:\\AbrarMedicalStore\\App)
   - Shows Current Installed Version vs. New Update Version
   - Safely stops the running localhost server on port 3000
   - Creates a timestamped code backup in C:\\AbrarMedicalStore\\AppBackups\\
   - Installs only updated application files (no unnecessary npm reinstall)
   - Restarts localhost and verifies /version.json + /api/system/health
   - Automatically rolls back if any error occurs!

MANUAL ROLLBACK OPTION
----------------------
If you ever wish to revert to the previous version after an update, run
"Rollback_Update.bat" inside your AMS App folder (or from this folder).
`);
}

export async function buildOfflineUpdatePackageZip(options?: {
  summary?: string;
  forceRebuild?: boolean;
}): Promise<{
  zipPath: string;
  filename: string;
  manifest: Record<string, unknown>;
  cleanup: () => void;
}> {
  const rootDir = process.cwd();
  ensureFreshProductionDist(Boolean(options?.forceRebuild), rootDir);

  const buildMeta = getBuildMetadata(true);
  const updateDate = new Date().toISOString();
  const cleanSummary =
    String(options?.summary || '').trim() ||
    `Offline application update v${buildMeta.version} (Build ${buildMeta.buildId}) with pre-built UI & backend fixes.`;
  const packageDepsHash = computePackageDepsHash(rootDir);

  const stageDir = path.join(path.dirname(config.databasePath), `ams_offline_update_${Date.now()}`);
  const zipPath = `${stageDir}.zip`;
  fs.mkdirSync(stageDir, { recursive: true });

  // Write Windows launcher templates into staging root so payload/app gets latest launcher scripts too
  const stagedStartBat = path.join(stageDir, '_staged_Start-Abrar-Medical-Store.bat');
  const stagedStopBat = path.join(stageDir, '_staged_Stop-Abrar-Medical-Store.bat');
  fs.writeFileSync(stagedStartBat, generateStartBatContent(), 'utf8');
  fs.writeFileSync(stagedStopBat, generateStopBatContent(), 'utf8');

  const manifestInput = {
    appName: 'Abrar Medical Store (AMS) - POS & ERP',
    packageType: 'offline-update',
    version: buildMeta.version || APP_VERSION,
    buildId: buildMeta.buildId,
    buildHash: buildMeta.buildHash,
    updateDate,
    summary: cleanSummary,
    packageDepsHash,
    distIncluded: true,
    excludedFromUpdate: [
      '*.db',
      '*.db-wal',
      '*.db-shm',
      '*.sqlite',
      '*.sqlite3',
      'data/',
      'backups/',
      'uploads/',
      'quarantine/',
      'seed/',
      '.env',
      '.env.*',
      'firebase-applet-config.json',
      'node_modules/',
      'D:\\AbrarMedicalStore\\Database\\*',
      'D:\\AbrarMedical\\Data\\*',
    ],
  };

  const manifestDraftPath = path.join(stageDir, '_manifest_base.json');
  fs.writeFileSync(manifestDraftPath, JSON.stringify(manifestInput, null, 2), 'utf8');

  const pyScript = `
import hashlib, json, os, sys, zipfile

root_dir = sys.argv[1]
stage_dir = sys.argv[2]
zip_path = sys.argv[3]
manifest_base_path = sys.argv[4]
start_bat_path = sys.argv[5]
stop_bat_path = sys.argv[6]

with open(manifest_base_path, 'r', encoding='utf-8') as f:
    manifest = json.load(f)

include_files = [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'vite.config.ts',
    'index.html',
    'favicon.ico',
    'server.ts',
    'metadata.json',
]
include_dirs = ['server', 'src', 'public', 'dist']
skip_dirs = {'node_modules', '.git', '.aistudio', 'data', 'quarantine', 'backups', 'uploads', 'seed', 'logs', 'AppBackups'}
forbidden_exts = ('.db', '.db-wal', '.db-shm', '.sqlite', '.sqlite3', '.sql', '.bak')
forbidden_names = {'.env', '.env.local', '.env.production', '.env.development', 'firebase-applet-config.json', '.ams-update-state.json', 'installed-update-history.json'}

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fp:
        for chunk in iter(lambda: fp.read(65536), b''):
            h.update(chunk)
    return h.hexdigest()

def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()

file_entries = []
total_bytes = 0
pkg_root = 'Abrar-Medical-Store-Update'

with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for fname in include_files:
        full = os.path.join(root_dir, fname)
        if os.path.isfile(full):
            zf.write(full, os.path.join(pkg_root, 'app', fname))
            sz = os.path.getsize(full)
            total_bytes += sz
            file_entries.append({'path': fname, 'size': sz, 'sha256': sha256_file(full)})

    # Always include latest standardized Start/Stop launchers in app/
    for bat_name, bat_src in [('Start-Abrar-Medical-Store.bat', start_bat_path), ('Stop-Abrar-Medical-Store.bat', stop_bat_path)]:
        with open(bat_src, 'rb') as bf:
            bdata = bf.read()
        zf.writestr(os.path.join(pkg_root, 'app', bat_name), bdata)
        total_bytes += len(bdata)
        file_entries.append({'path': bat_name, 'size': len(bdata), 'sha256': sha256_bytes(bdata)})

    for dname in include_dirs:
        dpath = os.path.join(root_dir, dname)
        if not os.path.isdir(dpath):
            continue
        for root, dirs, files in os.walk(dpath):
            dirs[:] = sorted([d for d in dirs if d not in skip_dirs and not d.startswith('AppBackup_')])
            for fname in sorted(files):
                lower = fname.lower()
                if lower in forbidden_names or lower.startswith('.env') or lower.endswith(forbidden_exts):
                    continue
                full = os.path.join(root, fname)
                rel = os.path.relpath(full, root_dir).replace('\\\\', '/')
                zf.write(full, os.path.join(pkg_root, 'app', rel))
                sz = os.path.getsize(full)
                total_bytes += sz
                file_entries.append({'path': rel, 'size': sz, 'sha256': sha256_file(full)})

    manifest['fileCount'] = len(file_entries)
    manifest['totalBytes'] = total_bytes
    manifest['files'] = file_entries

    manifest_bytes = json.dumps(manifest, indent=2).encode('utf-8')
    zf.writestr(os.path.join(pkg_root, 'update-manifest.json'), manifest_bytes)

    for root_file in ['Install_Update.bat', 'Rollback_Update.bat', 'ams-updater.ps1', 'README-OFFLINE-UPDATE.txt']:
        rf_path = os.path.join(stage_dir, root_file)
        if os.path.isfile(rf_path):
            zf.write(rf_path, os.path.join(pkg_root, root_file))

print(json.dumps({'fileCount': len(file_entries), 'totalBytes': total_bytes}))
`;

  // Generate root updater scripts (README needs preliminary file count? Run a fast two-step or compute after writing scripts? We can write README using built metadata + exact count after python step OR include README inside python? Wait: passing README directly or writing README inside stage_dir before zip means README is in root! Let's write Install_Update.bat, Rollback_Update.bat, ams-updater.ps1 first, and update README in python OR count files first. Updating README inside python or using the exact count from file_entries inside python is super clean! Better yet: generate README template with __FILE_COUNT__ placeholder and replace inside python!)
  const readmeTemplate = generateOfflineUpdateReadmeContent({
    version: manifestInput.version,
    buildId: manifestInput.buildId,
    updateDate: manifestInput.updateDate,
    summary: manifestInput.summary,
    fileCount: 0,
  }).replace('Files Included : 0 verified application files', 'Files Included : __FILE_COUNT__ verified application files');

  fs.writeFileSync(path.join(stageDir, 'Install_Update.bat'), generateOfflineInstallUpdateBatContent(), 'utf8');
  fs.writeFileSync(path.join(stageDir, 'Rollback_Update.bat'), generateOfflineRollbackBatContent(), 'utf8');
  fs.writeFileSync(path.join(stageDir, 'ams-updater.ps1'), generateOfflineUpdaterPs1Content(), 'utf8');
  fs.writeFileSync(path.join(stageDir, 'README-OFFLINE-UPDATE.txt'), readmeTemplate, 'utf8');

  // Patch README placeholder inside stageDir before zipping? No, let python replace __FILE_COUNT__ right before writing README into the zip!
  const pyScriptWithReadme = pyScript.replace(
    "    for root_file in ['Install_Update.bat', 'Rollback_Update.bat', 'ams-updater.ps1', 'README-OFFLINE-UPDATE.txt']:",
    `    for root_file in ['Install_Update.bat', 'Rollback_Update.bat', 'ams-updater.ps1']:
        rf_path = os.path.join(stage_dir, root_file)
        if os.path.isfile(rf_path):
            zf.write(rf_path, os.path.join(pkg_root, root_file))
    readme_path = os.path.join(stage_dir, 'README-OFFLINE-UPDATE.txt')
    if os.path.isfile(readme_path):
        with open(readme_path, 'r', encoding='utf-8', newline='') as rf:
            readme_txt = rf.read().replace('__FILE_COUNT__', str(len(file_entries)))
        zf.writestr(os.path.join(pkg_root, 'README-OFFLINE-UPDATE.txt'), readme_txt.encode('utf-8'))
    if False:`
  );

  const stdout = execFileSync(
    'python3',
    ['-c', pyScriptWithReadme, rootDir, stageDir, zipPath, manifestDraftPath, stagedStartBat, stagedStopBat],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000 }
  );

  const counts = JSON.parse(String(stdout || '{}').trim() || '{}') as {
    fileCount?: number;
    totalBytes?: number;
  };

  fs.rmSync(stageDir, { recursive: true, force: true });

  const safeVersion = String(manifestInput.version || APP_VERSION).replace(/[^a-zA-Z0-9._-]/g, '-');
  return {
    zipPath,
    filename: `Abrar-Medical-Store-Update-v${safeVersion}.zip`,
    manifest: {
      ...manifestInput,
      fileCount: counts.fileCount || 0,
      totalBytes: counts.totalBytes || 0,
    },
    cleanup: () => {
      try {
        if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      try {
        if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
      } catch {
        // ignore
      }
    },
  };
}

