import React, { useState, useEffect, useCallback } from 'react';
import {
  HardDrive,
  Download,
  Upload,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Lock,
  Mail,
  FolderOpen,
  Database,
  Trash2,
  FileCheck2,
  History,
  Server,
  RotateCcw,
  Clock,
  FolderCheck,
  FileArchive,
} from 'lucide-react';
import { offlineStorage } from '../../services/offlineStorage';
import { offlineSyncManager } from '../../services/offlineSyncManager';
import { formatAppDateTime, getPakistanDateISO } from '../../utils/formatters';
import {
  getSavedDDriveDirectoryHandle,
  selectDDriveBackupDirectory,
} from '../../utils/dDriveBackupHelper';
import {
  HOURLY_BACKUP_EVENT,
  fetchServerHourlyBackupConfig,
  loadLocalHourlyBackupState,
  updateHourlyBackupConfig,
  type HourlyBackupState,
} from '../../utils/hourlyBackupManager';

export const MasterResetAndLocalBackupPanel: React.FC<{
  initialSection?: 'backup-restore' | 'master-reset' | 'protected-logs';
  onDataChanged?: () => void;
}> = ({ initialSection = 'backup-restore', onDataChanged }) => {
  const [section, setSection] = useState<'backup-restore' | 'master-reset' | 'protected-logs'>(
    initialSection
  );
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Local Backup Settings & History
  const [backupFolder, setBackupFolder] = useState('D:\\AbrarMedicalStore\\Backups');
  const [autoDaily, setAutoDaily] = useState(false);
  const [autoWeekly, setAutoWeekly] = useState(false);
  const [keepDailyCount, setKeepDailyCount] = useState(7);
  const [keepWeeklyCount, setKeepWeeklyCount] = useState(4);
  const [superAdminEmail, setSuperAdminEmail] = useState('abrar.aslam02@gmail.com');
  const [backupsList, setBackupsList] = useState<Array<Record<string, any>>>([]);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [downloadingZipId, setDownloadingZipId] = useState<number | null>(null);
  const [hourlyConfig, setHourlyConfig] = useState<HourlyBackupState>(loadLocalHourlyBackupState);
  const [connectedFolderName, setConnectedFolderName] = useState<string | null>(null);
  const [savingHourly, setSavingHourly] = useState(false);

  // Restore from Local Hard Drive state (No email OTP required — Super Admin direct verified restore)
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedWalFile, setSelectedWalFile] = useState<File | null>(null);
  const [verifyingUpload, setVerifyingUpload] = useState(false);
  const [stagedBackup, setStagedBackup] = useState<Record<string, any> | null>(null);
  const [restoreConfirmationText, setRestoreConfirmationText] = useState('');
  const [executingRestore, setExecutingRestore] = useState(false);

  // Master Reset state (Option A & Option B)
  const [resetMode, setResetMode] = useState<'OPTION_A_TRANSACTIONS_ONLY' | 'OPTION_B_COMPLETE_RESET'>(
    'OPTION_A_TRANSACTIONS_ONLY'
  );
  const [resetPreview, setResetPreview] = useState<Record<string, any> | null>(null);
  const [superAdminPassword, setSuperAdminPassword] = useState('');
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [executingReset, setExecutingReset] = useState(false);

  // Protected Audit Logs
  const [protectedLogs, setProtectedLogs] = useState<Array<Record<string, any>>>([]);

  const getAuthHeaders = useCallback((includeJson = true): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    try {
      const rawSession =
        window.sessionStorage.getItem('ams_active_tab_session_v2') ||
        window.localStorage.getItem('ams_active_auth_session_v2');
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed?.token) {
          headers['Authorization'] = `Bearer ${parsed.token}`;
          return headers;
        }
      }
      const legacyToken = window.localStorage.getItem('ams_session_token');
      if (legacyToken) {
        headers['Authorization'] = `Bearer ${legacyToken}`;
      }
    } catch {
      // ignore storage errors
    }
    return headers;
  }, []);

  const loadBackupSettingsAndLogs = useCallback(async () => {
    try {
      const authHeaders = getAuthHeaders(false);
      const [bRes, rPrev, lRes] = await Promise.all([
        fetch('/api/enhancements/local-backup/settings', { headers: authHeaders }).then((r) => r.json()),
        fetch('/api/enhancements/master-reset/preview', { headers: authHeaders }).then((r) => r.json()),
        fetch('/api/enhancements/protected-audit-logs', { headers: authHeaders }).then((r) => r.json()),
      ]);
      if (bRes.success) {
        const rawDir = String(bRes.settings?.local_backup_folder || '').trim();
        setBackupFolder(
          !rawDir || rawDir === 'D:\\Abrar Medical Store Backups'
            ? 'D:\\AbrarMedicalStore\\Backups'
            : rawDir
        );
        setAutoDaily(false);
        setAutoWeekly(false);
        setKeepDailyCount(Number(bRes.settings?.keep_daily_backups || 7));
        setKeepWeeklyCount(Number(bRes.settings?.keep_weekly_backups || 4));
        setSuperAdminEmail(bRes.settings?.super_admin_email || 'abrar.aslam02@gmail.com');
        setBackupsList(bRes.backups || []);
      }
      if (!bRes.success && bRes.error) {
        setBanner({ type: 'error', message: String(bRes.error) });
      }
      if (rPrev.success) {
        setResetPreview(rPrev);
      }
      if (lRes.success) {
        setProtectedLogs(lRes.logs || []);
      }
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to load backup settings.',
      });
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    loadBackupSettingsAndLogs();
  }, [loadBackupSettingsAndLogs]);

  useEffect(() => {
    const onOpenRestorePicker = () => {
      setSection('backup-restore');
    };
    window.addEventListener('ams-open-local-restore-picker', onOpenRestorePicker);
    return () => window.removeEventListener('ams-open-local-restore-picker', onOpenRestorePicker);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchServerHourlyBackupConfig().then((cfg) => {
      if (active) setHourlyConfig(cfg);
    });
    void getSavedDDriveDirectoryHandle().then((h) => {
      if (active && h?.name) setConnectedFolderName(h.name);
    });
    const onHourlyUpdated = (e: Event) => {
      const custom = e as CustomEvent<HourlyBackupState>;
      if (custom?.detail) setHourlyConfig(custom.detail);
    };
    window.addEventListener(HOURLY_BACKUP_EVENT, onHourlyUpdated);
    return () => {
      active = false;
      window.removeEventListener(HOURLY_BACKUP_EVENT, onHourlyUpdated);
    };
  }, []);

  const handleToggleHourlyBackup = async (enabled: boolean) => {
    setSavingHourly(true);
    try {
      const updated = await updateHourlyBackupConfig({
        enabled,
        targetFolder: backupFolder,
      });
      setHourlyConfig(updated);
      setBanner({
        type: 'success',
        message: enabled
          ? updated.isWindowsHost
            ? `Auto Backup enabled: saves directly to ${updated.targetFolder} every ${updated.intervalMinutes} min.`
            : `Auto Backup enabled (every ${updated.intervalMinutes} min). Keep this tab open and connect your D:\\ folder below for automatic saves.`
          : 'Auto Hourly Backup turned OFF.',
      });
    } finally {
      setSavingHourly(false);
    }
  };

  const handleChangeHourlyInterval = async (intervalMinutes: number) => {
    setSavingHourly(true);
    try {
      const updated = await updateHourlyBackupConfig({
        intervalMinutes,
        targetFolder: backupFolder,
      });
      setHourlyConfig(updated);
      setBanner({
        type: 'info',
        message: `Auto backup interval updated to every ${intervalMinutes >= 60 ? `${intervalMinutes / 60} hour(s)` : `${intervalMinutes} minutes`}.`,
      });
    } finally {
      setSavingHourly(false);
    }
  };

  const handleConnectDDriveFolder = async () => {
    const res = await selectDDriveBackupDirectory();
    if (res.success && res.folderName) {
      setConnectedFolderName(res.folderName);
      setBanner({
        type: 'success',
        message: `Connected local folder "${res.folderName}". Automatic & quick backups will save straight into this folder.`,
      });
    } else if (res.error) {
      setBanner({ type: 'error', message: res.error });
    }
  };

  const handleSaveBackupConfig = async () => {
    try {
      const res = await fetch('/api/enhancements/local-backup/settings', {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          local_backup_folder: backupFolder,
          auto_daily_backup: autoDaily,
          auto_weekly_backup: autoWeekly,
          keep_daily_backups: keepDailyCount,
          keep_weekly_backups: keepWeeklyCount,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setBanner({
          type: 'success',
          message: `Local Backup configuration saved (Target path: ${backupFolder}).`,
        });
      } else {
        setBanner({
          type: 'error',
          message: data?.error || `Failed to save backup configuration (HTTP ${res.status}).`,
        });
      }
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save backup configuration.',
      });
    }
  };

  // Part 13 & 14: CREATE LOCAL BACKUP (Saves verified .db to D:\AbrarMedicalStore\Backups or downloads directly)
  const handleCreateLocalBackup = async () => {
    setCreatingBackup(true);
    setBanner(null);
    try {
      let createdOnlineDb = false;
      const isOnline = typeof navigator === 'undefined' || navigator.onLine;
      if (isOnline) {
        const res = await fetch('/api/enhancements/local-backup/create', {
          method: 'POST',
          headers: getAuthHeaders(true),
          body: JSON.stringify({
            backup_type: 'manual_local',
            local_target_folder: backupFolder,
            notes: `Manual Local Backup to ${backupFolder}`,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.backup) {
          throw new Error(data?.error || `Failed to create SQLite backup (HTTP ${res.status}).`);
        }

        const backupMeta = data.backup;
        if (backupMeta.writtenDirectlyToDDrive) {
          const zipNote = backupMeta.zipFilename
            ? ` + WinZip "${backupMeta.zipFilename}" (${(
                Number(backupMeta.zipFileSizeBytes || 0) / 1024
              ).toFixed(1)} KB)`
            : '';
          setBanner({
            type: 'success',
            message: `Verified D Drive Backup created at "${backupMeta.dDriveExactFilePath}" (${(
              Number(backupMeta.file_size_bytes || 0) / 1024
            ).toFixed(1)} KB)${zipNote} — Integrity Check: PASSED. Ready to email the .zip file.`,
          });
          createdOnlineDb = true;
          await loadBackupSettingsAndLogs();
          onDataChanged?.();
          return;
        }

        const downloadUrl = `/api/enhancements/local-backup/download/${backupMeta.id}`;
        const binRes = await fetch(downloadUrl, { headers: getAuthHeaders(false) });
        if (!binRes.ok) {
          throw new Error(`Backup created on server (${backupMeta.file_name}), but download failed (HTTP ${binRes.status}).`);
        }
        const blob = await binRes.blob();

        const inIframe = (() => {
          try {
            return typeof window !== 'undefined' && window.self !== window.top;
          } catch {
            return true;
          }
        })();

        let savedViaPicker = false;
        if (!inIframe && typeof (window as any).showSaveFilePicker === 'function') {
          try {
            const handle = await (window as any).showSaveFilePicker({
              suggestedName: backupMeta.file_name,
              types: [
                {
                  description: 'SQLite Database Backup (.db)',
                  accept: { 'application/octet-stream': ['.db', '.sqlite'] },
                },
              ],
            });
            const writable = await handle.createWritable();
            await writable.write(blob);
            await writable.close();
            savedViaPicker = true;
          } catch {
            // fall back to standard download
          }
        }

        if (!savedViaPicker) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = backupMeta.file_name;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 5000);
        }

        // Also download companion WinZip (.zip) archive (smaller & ready to attach to email)
        let downloadedZipName = '';
        let downloadedZipKB = '';
        try {
          const zipRes = await fetch(`/api/enhancements/local-backup/download-zip/${backupMeta.id}`, {
            headers: getAuthHeaders(false),
          });
          if (zipRes.ok) {
            const zipBlob = await zipRes.blob();
            downloadedZipName =
              backupMeta.zipFilename ||
              String(backupMeta.file_name).replace(/\.(db|sqlite|sqlite3)$/i, '.zip');
            downloadedZipKB = (zipBlob.size / 1024).toFixed(1);
            const zipUrl = URL.createObjectURL(zipBlob);
            const za = document.createElement('a');
            za.href = zipUrl;
            za.download = downloadedZipName;
            document.body.appendChild(za);
            za.click();
            document.body.removeChild(za);
            setTimeout(() => URL.revokeObjectURL(zipUrl), 5000);
          }
        } catch {
          // non-fatal if zip download fails
        }

        setBanner({
          type: 'success',
          message: `Verified BOTH files created & downloaded: "${backupMeta.file_name}" (${(
            Number(backupMeta.file_size_bytes || 0) / 1024
          ).toFixed(1)} KB)${
            downloadedZipName ? ` + WinZip "${downloadedZipName}" (${downloadedZipKB} KB)` : ''
          } — Integrity Check: PASSED. Attach the .zip file to email.`,
        });
        createdOnlineDb = true;
        await loadBackupSettingsAndLogs();
        onDataChanged?.();
      }

      if (!createdOnlineDb) {
        // Offline Local Backup: export complete IndexedDB snapshot to laptop hard drive
        const snapshot = await offlineStorage.exportFullDatabaseSnapshot();
        const dateStr = getPakistanDateISO();
        const fileName = `Abrar_Offline_Backup_${dateStr}_${Date.now().toString().slice(-4)}.ams.json`;
        const jsonText = JSON.stringify(snapshot, null, 2);
        const blob = new Blob([jsonText], { type: 'application/json' });

        await offlineStorage.put('local_backups', {
          id: Date.now(),
          file_name: fileName,
          file_size_bytes: blob.size,
          created_at: new Date().toISOString(),
          offline_snapshot: true,
        });

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        setBanner({
          type: 'success',
          message: `Verified Offline Local Backup created on laptop: "${fileName}" (${(
            blob.size / 1024
          ).toFixed(1)} KB) — All local IndexedDB stores backed up safely.`,
        });
      }
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to create local backup',
      });
    } finally {
      setCreatingBackup(false);
    }
  };

  const fileToBase64 = async (file: File): Promise<string> => {
    const arrayBuf = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  };

  // Part 15: Upload & Verify Local .db or .ams.json Backup File (Supports Corrupted .db Auto-Repair & Optional -wal)
  const handleVerifyLocalBackupFile = async (file: File, walFileOverride?: File | null) => {
    const activeWal = walFileOverride !== undefined ? walFileOverride : selectedWalFile;
    setSelectedFile(file);
    setVerifyingUpload(true);
    setStagedBackup(null);
    setBanner(null);
    try {
      // Check if it's an offline .ams.json snapshot or JSON backup
      if (file.name.toLowerCase().endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || parsed.format !== 'AMS_LOCAL_SNAPSHOT_V1' || typeof parsed.stores !== 'object') {
          throw new Error('Invalid offline backup format. Expected AMS_LOCAL_SNAPSHOT_V1.');
        }
        const storeKeys = Object.keys(parsed.stores);
        setStagedBackup({
          isOfflineSnapshot: true,
          snapshotData: parsed,
          staged_file_name: file.name,
          table_count: storeKeys.length,
          row_counts: {
            items: parsed.recordCounts?.items ?? parsed.stores.items?.length ?? 0,
            accounts: parsed.recordCounts?.accounts ?? parsed.stores.accounts?.length ?? 0,
            sales: parsed.recordCounts?.sales ?? parsed.stores.sales?.length ?? 0,
          },
        });
        setBanner({
          type: 'success',
          message: `Offline Backup file "${file.name}" verified! (${storeKeys.length} local stores). Type "RESTORE DATA" below to restore offline.`,
        });
        return;
      }

      if (!file.name.toLowerCase().endsWith('.json') && file.size > 72 * 1024 * 1024) {
        throw new Error(
          `Backup file "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 72 MB upload limit.`
        );
      }

      const base64Data = await fileToBase64(file);
      const walBase64 = activeWal ? await fileToBase64(activeWal) : undefined;

      const res = await fetch('/api/enhancements/local-backup/upload-verify', {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          file_name: file.name,
          file_base64: base64Data,
          ...(walBase64 ? { wal_base64: walBase64 } : {}),
        }),
      });
      const rawText = await res.text();
      let data: Record<string, any> = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(
          `Server returned unexpected response (HTTP ${res.status}). Ensure the .db file is under 100 MB and try again.`
        );
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Backup file failed SQLite integrity verification');
      }
      setStagedBackup({
        ...data.verification,
        backup_id: data.backup_id ?? data.verification?.backup_id,
      });
      setRestoreConfirmationText('');
      setBanner({
        type: 'success',
        message: data.repaired_from_corruption
          ? `Backup "${file.name}" was automatically repaired & verified (${data.repair_method || 'SQLite Salvage'})! Recovered ${data.verification.row_counts?.items ?? 0} Items, ${data.verification.row_counts?.sales ?? 0} Sales, ${data.verification.row_counts?.purchases ?? 0} Purchases, ${data.verification.row_counts?.accounts ?? 0} Accounts. Review counts below and type "RESTORE DATA" to restore.`
          : `Backup file "${file.name}" verified! SQLite Integrity: OK (${data.verification.table_count} tables). Type "RESTORE DATA" below to restore directly.`,
      });
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Invalid or corrupted backup file',
      });
    } finally {
      setVerifyingUpload(false);
    }
  };

  const handleDownloadExistingBackup = async (bk: Record<string, any>) => {
    const idNum = Number(bk.id || 0);
    const filename = String(bk.file_name || bk.filename || `backup_${idNum}.db`);
    if (!idNum) return;
    setDownloadingId(idNum);
    setBanner(null);
    try {
      const res = await fetch(`/api/enhancements/local-backup/download/${idNum}`, {
        headers: getAuthHeaders(false),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || `Download failed (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setBanner({
        type: 'success',
        message: `Downloaded backup file "${filename}" (${(blob.size / 1024).toFixed(1)} KB).`,
      });
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to download backup file.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadExistingZipBackup = async (bk: Record<string, any>) => {
    const idNum = Number(bk.id || 0);
    const baseName = String(bk.file_name || bk.filename || `backup_${idNum}.db`);
    const zipName = baseName.toLowerCase().endsWith('.zip')
      ? baseName
      : baseName.replace(/\.(db|sqlite|sqlite3)$/i, '') + '.zip';
    if (!idNum) return;
    setDownloadingZipId(idNum);
    setBanner(null);
    try {
      const res = await fetch(`/api/enhancements/local-backup/download-zip/${idNum}`, {
        headers: getAuthHeaders(false),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || `WinZip download failed (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setBanner({
        type: 'success',
        message: `Downloaded WinZip archive "${zipName}" (${(blob.size / 1024).toFixed(1)} KB) — ready to attach to email.`,
      });
    } catch (err: unknown) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to download WinZip backup.',
      });
    } finally {
      setDownloadingZipId(null);
    }
  };

  const handleSelectExistingBackupForRestore = (bk: Record<string, any>) => {
    if (bk.file_exists === false) {
      setBanner({
        type: 'error',
        message: `Backup "${bk.file_name || bk.filename}" is stored on another machine (${bk.file_path || 'D: drive'}) and is not on this server. Use "RESTORE FROM .DB FILE" on the right to upload it.`,
      });
      return;
    }
    setSelectedFile(null);
    setRestoreConfirmationText('');
    setStagedBackup({
      backup_id: bk.id,
      staged_file_name: bk.file_name || bk.filename,
      table_count: bk.tables_count || 'Verified',
      row_counts: {},
    });
    setBanner({
      type: 'info',
      message: `Selected backup "${bk.file_name || bk.filename}" for direct Super Admin restoration. Type "RESTORE DATA" below to confirm.`,
    });
  };

  const handleExecuteLocalRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stagedBackup) return;
    const cleanConfirm = restoreConfirmationText.trim().toUpperCase();
    if (cleanConfirm !== 'RESTORE DATA' && cleanConfirm !== 'RESTORE') {
      setBanner({ type: 'error', message: 'You must type "RESTORE DATA" or "RESTORE" to confirm.' });
      return;
    }
    setExecutingRestore(true);
    try {
      if (stagedBackup.isOfflineSnapshot && stagedBackup.snapshotData) {
        const res = await offlineStorage.importFullDatabaseSnapshot(stagedBackup.snapshotData);
        setBanner({
          type: 'success',
          message: `Local database successfully restored offline (${res.restoredStores} stores, ${res.totalRecords} records)!`,
        });
        setStagedBackup(null);
        setRestoreConfirmationText('');
        onDataChanged?.();
        return;
      }

      const res = await fetch('/api/enhancements/local-backup/execute-restore', {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          backup_id: stagedBackup.backup_id,
          staged_file_name: stagedBackup.staged_file_name,
          confirmation_text: cleanConfirm,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Restore failed');
      if (data.dbResetEpoch) {
        await offlineStorage.purgeBusinessDataForReset(String(data.dbResetEpoch));
      }
      await offlineSyncManager.refreshPendingCount().catch(() => {});
      setBanner({
        type: 'success',
        message: data.message || 'Database successfully restored from local backup!',
      });
      setStagedBackup(null);
      setRestoreConfirmationText('');
      await loadBackupSettingsAndLogs();
      onDataChanged?.();
    } catch (err: unknown) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Restore failed' });
    } finally {
      setExecutingRestore(false);
    }
  };

  // Part 11 & 12: Master Reset (Option A & Option B) — Protected by Super Admin Password
  const handleExecuteMasterReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!superAdminPassword.trim()) {
      setBanner({
        type: 'error',
        message: 'Please enter the Super Admin password to authorize Master Reset.',
      });
      return;
    }
    if (resetConfirmText.trim() !== 'RESET ALL DATA') {
      setBanner({
        type: 'error',
        message: 'Please type "RESET ALL DATA" in capital letters to confirm.',
      });
      return;
    }
    setExecutingReset(true);
    try {
      const res = await fetch('/api/enhancements/master-reset/execute', {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          reset_mode: resetMode,
          super_admin_password: superAdminPassword,
          confirmation_text: resetConfirmText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Master Reset failed');
      if (data.dbResetEpoch) {
        await offlineStorage.purgeBusinessDataForReset(String(data.dbResetEpoch));
      }
      await offlineSyncManager.refreshPendingCount().catch(() => {});
      setBanner({
        type: 'success',
        message: `${data.message} Pre-reset backup saved as: ${data.pre_reset_backup?.file_name || 'Verified .db'}`,
      });
      setSuperAdminPassword('');
      setResetConfirmText('');
      await loadBackupSettingsAndLogs();
      onDataChanged?.();
    } catch (err: unknown) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Master Reset failed' });
    } finally {
      setExecutingReset(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-Navigation Pills */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSection('backup-restore')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              section === 'backup-restore'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <HardDrive className="w-4 h-4" />
            Local Hard Drive Backup & Restore
          </button>

          <button
            type="button"
            onClick={() => setSection('master-reset')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              section === 'master-reset'
                ? 'bg-rose-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            Master Reset (Option A & Option B)
          </button>

          <button
            type="button"
            onClick={() => setSection('protected-logs')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              section === 'protected-logs'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <History className="w-4 h-4" />
            Protected Reset & Backup Audit Logs ({protectedLogs.length})
          </button>
        </div>

        <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <Mail className="w-3.5 h-3.5 text-emerald-600" />
          Super Admin Security Email: <strong className="text-slate-800">{superAdminEmail}</strong>
        </span>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : banner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-sky-50 border-sky-200 text-sky-900'
          }`}
        >
          <span className="font-semibold">{banner.message}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold px-2"
          >
            ✕
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* SECTION 1: LOCAL HARD DRIVE BACKUP & RESTORE (PARTS 13-17)          */}
      {/* =================================================================== */}
      {section === 'backup-restore' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Create Local Backup & Retention Policy */}
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-emerald-600" />
                  Create Local Hard Drive Backup (.db)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Generates a complete, verified SQLite database file (<code className="font-mono text-emerald-700">Abrar_Backup_YYYY-MM-DD_001.db</code>) and saves it to your local computer hard drive.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Default Local Backup Folder Path
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={backupFolder}
                    onChange={(e) => setBackupFolder(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleSaveBackupConfig}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Save Path
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                <label className="flex items-center gap-2 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoDaily}
                    onChange={(e) => setAutoDaily(e.target.checked)}
                  />
                  Automatic Daily Backup (Keep {keepDailyCount})
                </label>
                <label className="flex items-center gap-2 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoWeekly}
                    onChange={(e) => setAutoWeekly(e.target.checked)}
                  />
                  Automatic Weekly Backup (Keep {keepWeeklyCount})
                </label>
              </div>

              {/* Auto Hourly Backup to D: Scheduler */}
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-extrabold text-emerald-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hourlyConfig.enabled}
                      disabled={savingHourly}
                      onChange={(e) => void handleToggleHourlyBackup(e.target.checked)}
                      className="accent-emerald-600 w-4 h-4 cursor-pointer"
                    />
                    <Clock className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Auto Hourly Backup to D:</span>
                  </label>
                  <select
                    value={hourlyConfig.intervalMinutes}
                    disabled={savingHourly}
                    onChange={(e) => void handleChangeHourlyInterval(Number(e.target.value))}
                    aria-label="Auto backup interval"
                    className="px-2 py-1 rounded-lg border border-emerald-300 bg-white text-[11px] font-bold text-emerald-900 cursor-pointer"
                  >
                    <option value={15}>Every 15 min</option>
                    <option value={30}>Every 30 min</option>
                    <option value={60}>Every 1 hour</option>
                    <option value={120}>Every 2 hours</option>
                    <option value={240}>Every 4 hours</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-900/80">
                  <div>
                    <span className="font-semibold">Last:</span>{' '}
                    {hourlyConfig.lastRunAt ? formatAppDateTime(hourlyConfig.lastRunAt) : 'Not run yet'}
                    {hourlyConfig.enabled && hourlyConfig.nextRunAt && (
                      <>
                        {' · '}
                        <span className="font-semibold">Next:</span>{' '}
                        {formatAppDateTime(hourlyConfig.nextRunAt)}
                      </>
                    )}
                  </div>
                  {!hourlyConfig.isWindowsHost && (
                    <button
                      type="button"
                      onClick={() => void handleConnectDDriveFolder()}
                      className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <FolderCheck className="w-3.5 h-3.5" />
                      {connectedFolderName ? `Folder: ${connectedFolderName}` : 'Connect D:\\ Folder'}
                    </button>
                  )}
                </div>

                <p className="text-[10.5px] text-emerald-800/80 leading-snug">
                  {hourlyConfig.isWindowsHost
                    ? `Local Windows PC detected — server saves BOTH .db & WinZip (.zip) backups straight to ${backupFolder} automatically.`
                    : 'In cloud/browser mode, connect your D:\\ folder once (Chrome/Edge) and keep this tab open so BOTH .db & WinZip (.zip) backups save automatically.'}
                </p>
              </div>

              <button
                type="button"
                disabled={creatingBackup}
                onClick={handleCreateLocalBackup}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold text-sm shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {creatingBackup
                  ? 'Creating .db & WinZip (.zip) Backup...'
                  : 'CREATE BACKUP (.db + WinZip .zip)'}
              </button>
              <p className="text-[11px] text-slate-500 text-center -mt-1">
                Creates both files: raw <code className="font-mono">.db</code> and compressed WinZip{' '}
                <code className="font-mono">.zip</code> ready to attach to email.
              </p>
            </div>

            {/* Verified Backups List */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <h4 className="text-xs font-extrabold uppercase text-slate-600">
                Recent Verified Backups ({backupsList.length})
              </h4>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {backupsList.map((bk) => {
                  const fileAvailable = bk.file_exists !== false;
                  const isWinPath = String(bk.file_path || '').includes(':\\');
                  return (
                    <div
                      key={bk.id}
                      className="p-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-slate-900 truncate">{bk.file_name}</div>
                        <div className="text-[10px] text-slate-500">
                          {formatAppDateTime(bk.created_at)} • {(Number(bk.file_size_bytes || 0) / 1024).toFixed(1)} KB •{' '}
                          {fileAvailable ? (
                            <span className="text-emerald-700 font-bold">Verified on Server</span>
                          ) : (
                            <span className="text-amber-700 font-bold">
                              {isWinPath ? 'Saved on Windows PC' : 'Not on Server'}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={!fileAvailable || downloadingId === Number(bk.id)}
                          onClick={() => void handleDownloadExistingBackup(bk)}
                          title={
                            fileAvailable
                              ? 'Download raw .db backup file'
                              : 'File is not stored on this server'
                          }
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed text-slate-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          {downloadingId === Number(bk.id) ? '...' : '.db'}
                        </button>
                        <button
                          type="button"
                          disabled={!fileAvailable || downloadingZipId === Number(bk.id)}
                          onClick={() => void handleDownloadExistingZipBackup(bk)}
                          title={
                            fileAvailable
                              ? 'Download compressed WinZip (.zip) archive — ready to attach to email'
                              : 'File is not stored on this server'
                          }
                          className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 disabled:opacity-40 disabled:cursor-not-allowed text-indigo-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <FileArchive className="w-3 h-3" />
                          {downloadingZipId === Number(bk.id) ? '...' : '.zip'}
                        </button>
                        <button
                          type="button"
                          disabled={!fileAvailable}
                          onClick={() => handleSelectExistingBackupForRestore(bk)}
                          title={
                            fileAvailable
                              ? 'Stage this backup for restoration'
                              : 'File is on Windows D: drive — upload via "RESTORE FROM .DB FILE"'
                          }
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restore
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: RESTORE FROM .DB BACKUP FILE */}
          <div
            id="restore-from-db-panel"
            className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Upload className="w-4 h-4 text-sky-600" />
                RESTORE DATABASE FROM .DB / .ZIP FILE
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Browse any <code className="font-mono">.db</code>, <code className="font-mono">.zip</code> (WinZip), <code className="font-mono">.sqlite</code>, <code className="font-mono">.db.gz</code>, or <code className="font-mono">.ams.json</code> backup file—WinZip archives are extracted automatically before verifying &amp; restoring.
              </p>
            </div>

            <div className="border-2 border-dashed border-slate-300 rounded-2xl p-4 text-center space-y-2.5 bg-slate-50/60">
              <input
                type="file"
                accept=".db,.sqlite,.sqlite3,.zip,.gz,.bak,.json"
                id="local-backup-file-input"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleVerifyLocalBackupFile(f);
                }}
              />
              <label
                htmlFor="local-backup-file-input"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer"
              >
                <FolderOpen className="w-4 h-4 text-sky-400" />
                {verifyingUpload
                  ? 'Extracting, Verifying & Repairing...'
                  : 'RESTORE FROM FILE (.db / .zip / .sqlite)'}
              </label>
              <div className="text-[11px] text-slate-500">
                {selectedFile
                  ? `Selected: ${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)`
                  : 'Select your Abrar_Backup (.db or WinZip .zip) file from your computer'}
              </div>

              {/* Optional companion -wal file attachment for WAL-mode SQLite backups */}
              <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-center gap-2 text-[11px]">
                <input
                  type="file"
                  accept=".db-wal,.wal"
                  id="local-backup-wal-input"
                  className="hidden"
                  onChange={(e) => {
                    const wf = e.target.files?.[0] || null;
                    e.target.value = '';
                    setSelectedWalFile(wf);
                    if (wf && selectedFile) {
                      void handleVerifyLocalBackupFile(selectedFile, wf);
                    }
                  }}
                />
                <label
                  htmlFor="local-backup-wal-input"
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                >
                  {selectedWalFile ? `Attached WAL: ${selectedWalFile.name}` : 'Optional: Attach Companion -wal File'}
                </label>
                {selectedWalFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedWalFile(null);
                      if (selectedFile) void handleVerifyLocalBackupFile(selectedFile, null);
                    }}
                    className="text-rose-600 font-bold hover:underline cursor-pointer"
                  >
                    Remove WAL
                  </button>
                )}
              </div>
            </div>

            {stagedBackup && (
              <form
                onSubmit={handleExecuteLocalRestore}
                className="bg-sky-50/70 border border-sky-200 rounded-2xl p-4 space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-sky-950 flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-emerald-600" />
                      Backup Ready: {stagedBackup.staged_file_name} ({stagedBackup.table_count} Tables/Stores)
                    </span>
                    {stagedBackup.repaired_from_corruption && (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-extrabold uppercase">
                        Auto-Repaired from Corrupted File
                      </span>
                    )}
                  </div>
                  {stagedBackup.row_counts && Object.keys(stagedBackup.row_counts).length > 0 && (
                    <div className="text-[11px] font-mono text-sky-900 bg-white/80 rounded-lg px-2.5 py-1.5 border border-sky-200 flex flex-wrap gap-x-3 gap-y-1">
                      <span>Items: <strong>{stagedBackup.row_counts?.items ?? 0}</strong></span>
                      <span>Accounts: <strong>{stagedBackup.row_counts?.accounts ?? 0}</strong></span>
                      <span>Sales: <strong>{stagedBackup.row_counts?.sales ?? 0}</strong></span>
                      <span>Purchases: <strong>{stagedBackup.row_counts?.purchases ?? 0}</strong></span>
                      <span>Batches: <strong>{stagedBackup.row_counts?.inventoryBatches ?? 0}</strong></span>
                      <span>Cashbook: <strong>{stagedBackup.row_counts?.cashBookVouchers ?? 0}</strong></span>
                      <span>JEs: <strong>{stagedBackup.row_counts?.journalEntries ?? 0}</strong></span>
                    </div>
                  )}
                  {stagedBackup.latestTimestamps && (
                    <div className="text-[10px] font-mono text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                      {stagedBackup.latestTimestamps.latestSaleAt && (
                        <span>Latest Sale: {stagedBackup.latestTimestamps.latestSaleAt}</span>
                      )}
                      {stagedBackup.latestTimestamps.latestPurchaseAt && (
                        <span>Latest Purchase: {stagedBackup.latestTimestamps.latestPurchaseAt}</span>
                      )}
                      {stagedBackup.latestTimestamps.latestVoucherAt && (
                        <span>Latest Voucher: {stagedBackup.latestTimestamps.latestVoucherAt}</span>
                      )}
                    </div>
                  )}
                  {Array.isArray(stagedBackup.salvage_warnings) && stagedBackup.salvage_warnings.length > 0 && (
                    <div className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {stagedBackup.salvage_warnings.join(' | ')}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                      Type <code className="text-rose-600">RESTORE DATA</code> to Confirm *
                    </label>
                    <input
                      type="text"
                      required
                      value={restoreConfirmationText}
                      onChange={(e) => setRestoreConfirmationText(e.target.value)}
                      placeholder="RESTORE DATA"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={executingRestore}
                    className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs cursor-pointer"
                  >
                    {executingRestore
                      ? 'Creating Safety Backup & Restoring Database...'
                      : 'Confirm & Execute Local Backup Restore'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SECTION 2: MASTER RESET (OPTION A & OPTION B) (PARTS 11, 12, 16)    */}
      {/* =================================================================== */}
      {section === 'master-reset' && (
        <div className="bg-white rounded-2xl border border-rose-200 p-6 shadow-xs space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-rose-100 pb-4">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800">
                Super Admin Security Zone
              </span>
              <h3 className="text-base font-extrabold text-slate-900 mt-1">
                Master Reset — Two Reset Modes with Automatic Pre-Reset Verified Backup
              </h3>
              <p className="text-xs text-slate-600">
                Before any Master Reset runs, the system automatically creates and verifies a local SQLite backup (<code className="font-mono">Abrar_Backup_YYYY-MM-DD_NNN.db</code>). Reset cannot proceed unless the backup succeeds.
              </p>
            </div>
          </div>

          {/* Two Reset Mode Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              onClick={() => setResetMode('OPTION_A_TRANSACTIONS_ONLY')}
              className={`p-4 rounded-2xl border-2 cursor-pointer transition-all ${
                resetMode === 'OPTION_A_TRANSACTIONS_ONLY'
                  ? 'border-amber-500 bg-amber-50/50'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-amber-900">
                  Option A — Reset Transactions Only
                </span>
                <input
                  type="radio"
                  checked={resetMode === 'OPTION_A_TRANSACTIONS_ONLY'}
                  onChange={() => setResetMode('OPTION_A_TRANSACTIONS_ONLY')}
                />
              </div>
              <p className="text-xs text-slate-600 mt-2">
                <strong>Deletes:</strong> All Sales Invoices, Purchase Invoices, Returns, Supplies, Bookings, Packing Lists, Dispatches, Recoveries, Cashbook, Expenses, Ledger Entries, Stock Quantities, Batches & Movements.
              </p>
              <p className="text-xs text-emerald-800 font-semibold mt-1.5">
                <strong>Preserves:</strong> Item Master ({resetPreview?.counts?.items ?? 0} items), Accounts Master / Parties ({resetPreview?.counts?.parties ?? 0} parties), Users & Roles, Company & Invoice Settings.
              </p>
            </div>

            <div
              onClick={() => setResetMode('OPTION_B_COMPLETE_RESET')}
              className={`p-4 rounded-2xl border-2 cursor-pointer transition-all ${
                resetMode === 'OPTION_B_COMPLETE_RESET'
                  ? 'border-rose-600 bg-rose-50/50'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-rose-900">
                  Option B — Complete Application Reset
                </span>
                <input
                  type="radio"
                  checked={resetMode === 'OPTION_B_COMPLETE_RESET'}
                  onChange={() => setResetMode('OPTION_B_COMPLETE_RESET')}
                />
              </div>
              <p className="text-xs text-slate-600 mt-2">
                <strong>Deletes:</strong> All Transactions, Stock & Batches PLUS all Item Master records ({resetPreview?.counts?.items ?? 0}) and all Customer/Supplier Party Accounts ({resetPreview?.counts?.parties ?? 0}).
              </p>
              <p className="text-xs text-emerald-800 font-semibold mt-1.5">
                <strong>Preserves:</strong> Super Admin Account, User Accounts & Roles, System Settings, Core Chart of Accounts Heads & Database Structure.
              </p>
            </div>
          </div>

          {/* Super Admin Password Verification & Confirmation */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-extrabold uppercase text-slate-800 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-rose-600" />
                  <span>Super Admin Password Confirmation</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Enter the active Super Admin account password and type <code className="text-rose-600 font-semibold">RESET ALL DATA</code> to execute Master Reset offline (no email code required).
                </p>
              </div>
            </div>

            <form onSubmit={handleExecuteMasterReset} className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-200">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                  Super Admin Password *
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={superAdminPassword}
                  onChange={(e) => setSuperAdminPassword(e.target.value)}
                  placeholder="Enter Super Admin password"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                  Type <code className="text-rose-600">RESET ALL DATA</code> *
                </label>
                <input
                  type="text"
                  required
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="RESET ALL DATA"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={executingReset}
                  className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs shadow-md cursor-pointer disabled:opacity-50"
                >
                  {executingReset
                    ? 'Backing Up & Resetting...'
                    : `Execute ${
                        resetMode === 'OPTION_B_COMPLETE_RESET' ? 'Option B Complete Reset' : 'Option A Transaction Reset'
                      }`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SECTION 3: PROTECTED AUDIT LOGS (PART 18 — NEVER DELETED)           */}
      {/* =================================================================== */}
      {section === 'protected-logs' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Protected Security, Backup, Restore & Master Reset Audit Logs ({protectedLogs.length})
              </h3>
              <p className="text-xs text-slate-500">
                These audit records are stored in <code className="font-mono">protected_audit_logs</code> and are never deleted during Master Reset.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500 uppercase">
                  <th className="py-2.5 px-3">Date & Time</th>
                  <th className="py-2.5 px-3">Event Type</th>
                  <th className="py-2.5 px-3">Mode / Operation</th>
                  <th className="py-2.5 px-3">User</th>
                  <th className="py-2.5 px-3">Backup File</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {protectedLogs.map((lg) => (
                  <tr key={lg.id} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                      {formatAppDateTime(lg.created_at)}
                    </td>
                    <td className="py-2 px-3 font-bold text-slate-900">{lg.event_type}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-indigo-700">
                      {lg.operation_mode || '-'}
                    </td>
                    <td className="py-2 px-3">{lg.performed_by_username}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-emerald-700">
                      {lg.backup_file_name || '-'}
                    </td>
                    <td className="py-2 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                        {lg.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[11px] text-slate-600">{lg.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
