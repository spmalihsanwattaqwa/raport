import { auth } from '../firebase';
import {
  activateAcademicYearInFirestore,
  bulkDeleteStudentsInFirestore,
  checkAppInitializedFromFirestore,
  cloneClassesInFirestore,
  createAcademicYearInFirestore,
  deleteAcademicYearDataInFirestore,
  deleteClassInFirestore,
  deleteExtracurricularInFirestore,
  deleteStudentInFirestore,
  deleteSubjectInFirestore,
  deleteUserInFirestore,
  fetchBootstrapFromFirestore,
  generateReportsInFirestore,
  importStudentsInFirestore,
  importWorkbookToFirestore,
  previewSheetsViaProxy,
  processPromotionsInFirestore,
  resetReportsInFirestore,
  restoreSheetsToFirestore,
  saveClassInFirestore,
  saveDiplomasInFirestore,
  saveExtracurricularInFirestore,
  saveNotesBatchInFirestore,
  saveScoresBatchInFirestore,
  saveScoresMatrixInFirestore,
  saveStudentInFirestore,
  saveSubjectInFirestore,
  saveUserInFirestore,
  setupNewSchoolInFirestore,
  syncDisconnectInFirestore,
  syncEnsureInFirestore,
  syncPullIntoFirestore,
  syncPushFromFirestore,
  undoPromotionsInFirestore,
  updateAcademicYearInFirestore,
  updateSettingsInFirestore,
} from '../services/firestoreApi';

const SHEETS_BACKUP_KEY = 'erapor_sheets_sync_backup';

export interface SheetsSyncBackup {
  schoolName: string;
  webhookUrl: string;
  syncKey: string;
  autoSync: boolean;
}

export function getSheetsSyncBackup(): SheetsSyncBackup | null {
  try {
    const raw = localStorage.getItem(SHEETS_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SheetsSyncBackup>;
    if (!parsed.webhookUrl) return null;
    return {
      schoolName: String(parsed.schoolName || ''),
      webhookUrl: String(parsed.webhookUrl || ''),
      syncKey: String(parsed.syncKey || ''),
      autoSync: Boolean(parsed.autoSync),
    };
  } catch {
    return null;
  }
}

export function saveSheetsSyncBackup(backup: SheetsSyncBackup) {
  try {
    localStorage.setItem(SHEETS_BACKUP_KEY, JSON.stringify(backup));
  } catch {
    // ignore
  }
}

export function clearSheetsSyncBackup() {
  try {
    localStorage.removeItem(SHEETS_BACKUP_KEY);
  } catch {
    // ignore
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function parseJsonBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (!body || typeof body !== 'string') return {};
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  // Stateless backend helpers (offline NIK wilayah, Google Apps Script CORS proxy, & Gemini KK extractor)
  if (url.startsWith('/api/wilayah/') || url.startsWith('/api/sheets-proxy/') || url.startsWith('/api/kk/')) {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
      headers.set('Content-Type', 'application/json');
    }
    if (url.startsWith('/api/kk/') && auth.currentUser) {
      try {
        const token = await auth.currentUser.getIdToken();
        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
        }
      } catch {
        // let server handle missing/expired auth cleanly
      }
    }
    const res = await fetch(url, { ...options, headers });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok) {
      const message =
        typeof data === 'object' && data !== null && 'error' in data
          ? String((data as { error: unknown }).error)
          : `Permintaan gagal (${res.status})`;
      throw new ApiError(message, res.status);
    }
    return data as T;
  }

  const method = (options.method || 'GET').toUpperCase();
  const path = url.split('?')[0];
  const body = parseJsonBody(options.body);

  if (path === '/api/status' && method === 'GET') {
    return (await checkAppInitializedFromFirestore()) as T;
  }
  if (path === '/api/bootstrap' && method === 'GET') {
    return (await fetchBootstrapFromFirestore()) as T;
  }
  if (path === '/api/setup' && method === 'POST') {
    return (await setupNewSchoolInFirestore(body as Parameters<typeof setupNewSchoolInFirestore>[0])) as T;
  }
  if (path === '/api/setup/preview-sheets' && method === 'POST') {
    return (await previewSheetsViaProxy(
      String(body.webhookUrl || ''),
      String(body.syncKey || '')
    )) as T;
  }
  if (path === '/api/setup/restore-sheets' && method === 'POST') {
    return (await restoreSheetsToFirestore(body as Parameters<typeof restoreSheetsToFirestore>[0])) as T;
  }
  if (path === '/api/students' && method === 'POST') {
    return (await saveStudentInFirestore(body as Parameters<typeof saveStudentInFirestore>[0])) as T;
  }
  if (path === '/api/students/import' && method === 'POST') {
    return (await importStudentsInFirestore(body as Parameters<typeof importStudentsInFirestore>[0])) as T;
  }
  if (path === '/api/students/bulk-delete' && method === 'POST') {
    const wy = typeof body.workingYear === 'string' ? body.workingYear : undefined;
    return (await bulkDeleteStudentsInFirestore((body.studentIds as string[]) || [], wy)) as T;
  }
  if (path.startsWith('/api/students/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/students/'.length));
    const queryStr = url.includes('?') ? url.split('?')[1] : '';
    const wy = new URLSearchParams(queryStr).get('workingYear') || undefined;
    return (await deleteStudentInFirestore(id, wy)) as T;
  }
  if (path === '/api/classes' && method === 'POST') {
    return (await saveClassInFirestore(body as Parameters<typeof saveClassInFirestore>[0])) as T;
  }
  if (path === '/api/classes/clone' && method === 'POST') {
    return (await cloneClassesInFirestore(body as Parameters<typeof cloneClassesInFirestore>[0])) as T;
  }
  if (path.startsWith('/api/classes/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/classes/'.length));
    return (await deleteClassInFirestore(id)) as T;
  }
  if (path === '/api/subjects' && method === 'POST') {
    return (await saveSubjectInFirestore(body as Parameters<typeof saveSubjectInFirestore>[0])) as T;
  }
  if (path.startsWith('/api/subjects/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/subjects/'.length));
    const queryStr = url.includes('?') ? url.split('?')[1] : '';
    const wy = new URLSearchParams(queryStr).get('workingYear') || undefined;
    return (await deleteSubjectInFirestore(id, wy)) as T;
  }
  if (path === '/api/academic-years' && method === 'POST') {
    return (await createAcademicYearInFirestore(body as Parameters<typeof createAcademicYearInFirestore>[0])) as T;
  }
  if (path === '/api/academic-years/activate' && method === 'POST') {
    return (await activateAcademicYearInFirestore(body as Parameters<typeof activateAcademicYearInFirestore>[0])) as T;
  }
  if (path === '/api/academic-years/delete-data' && method === 'POST') {
    return (await deleteAcademicYearDataInFirestore(
      body as Parameters<typeof deleteAcademicYearDataInFirestore>[0]
    )) as T;
  }
  if (path.startsWith('/api/academic-years/') && method === 'PUT') {
    const id = decodeURIComponent(path.slice('/api/academic-years/'.length));
    return (await updateAcademicYearInFirestore(id, body as Parameters<typeof updateAcademicYearInFirestore>[1])) as T;
  }
  if (path === '/api/promotions/process' && method === 'POST') {
    return (await processPromotionsInFirestore(body as Parameters<typeof processPromotionsInFirestore>[0])) as T;
  }
  if (path === '/api/promotions/undo' && method === 'POST') {
    return (await undoPromotionsInFirestore(body as Parameters<typeof undoPromotionsInFirestore>[0])) as T;
  }
  if (path === '/api/diplomas/save' && method === 'POST') {
    return (await saveDiplomasInFirestore(body as Parameters<typeof saveDiplomasInFirestore>[0])) as T;
  }
  if (path === '/api/scores/batch' && method === 'POST') {
    return (await saveScoresBatchInFirestore(body as Parameters<typeof saveScoresBatchInFirestore>[0])) as T;
  }
  if (path === '/api/scores/batch-matrix' && method === 'POST') {
    return (await saveScoresMatrixInFirestore(body as Parameters<typeof saveScoresMatrixInFirestore>[0])) as T;
  }
  if (path === '/api/notes/batch' && method === 'POST') {
    return (await saveNotesBatchInFirestore(body as Parameters<typeof saveNotesBatchInFirestore>[0])) as T;
  }
  if (path === '/api/extracurricular' && method === 'POST') {
    return (await saveExtracurricularInFirestore(body as Parameters<typeof saveExtracurricularInFirestore>[0])) as T;
  }
  if (path.startsWith('/api/extracurricular/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/extracurricular/'.length));
    return (await deleteExtracurricularInFirestore(id)) as T;
  }
  if (path === '/api/reports/generate' && method === 'POST') {
    return (await generateReportsInFirestore(body as Parameters<typeof generateReportsInFirestore>[0])) as T;
  }
  if (path === '/api/reports/reset' && method === 'POST') {
    return (await resetReportsInFirestore(body as Parameters<typeof resetReportsInFirestore>[0])) as T;
  }
  if (path === '/api/settings' && method === 'PUT') {
    return (await updateSettingsInFirestore(body as Parameters<typeof updateSettingsInFirestore>[0])) as T;
  }
  if (path === '/api/sync/push' && method === 'POST') {
    return (await syncPushFromFirestore()) as T;
  }
  if (path === '/api/sync/pull' && method === 'POST') {
    return (await syncPullIntoFirestore()) as T;
  }
  if (path === '/api/sync/disconnect' && method === 'POST') {
    return (await syncDisconnectInFirestore()) as T;
  }
  if (path === '/api/sync/ensure' && method === 'POST') {
    return (await syncEnsureInFirestore()) as T;
  }
  if (path === '/api/workbook/import' && method === 'POST') {
    return (await importWorkbookToFirestore((body.tables as Record<string, unknown[]>) || {})) as T;
  }
  if (path === '/api/users' && method === 'POST') {
    return (await saveUserInFirestore(body as Parameters<typeof saveUserInFirestore>[0])) as T;
  }
  if (path.startsWith('/api/users/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/users/'.length));
    return (await deleteUserInFirestore(id)) as T;
  }

  throw new ApiError(`Endpoint tidak dikenali: ${method} ${path}`, 404);
}
