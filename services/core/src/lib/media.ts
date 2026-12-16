import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { newUuidV7 } from './ids.js';

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'application/pdf': '.pdf',
};

export interface ResolveBobUrlOptions {
  hfRepo?: string;
  apiBaseUrl?: string;
}

export function resolveBobUrl(
  key: string | null | undefined,
  options: ResolveBobUrlOptions = {},
): string | null {
  if (!key) return null;
  const trimmed = key.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const baseUrl = (options.apiBaseUrl ?? '').replace(/\/+$/, '');
  if (trimmed.startsWith('local/')) {
    return `${baseUrl}/api/v1/media/${trimmed}`;
  }

  const hfRepo = (options.hfRepo ?? env.HF_REPO ?? '').trim();
  if (trimmed.startsWith('eg-dump/') && hfRepo) {
    const encoded = trimmed
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `https://huggingface.co/buckets/${hfRepo}/resolve/${encoded}?download=true`;
  }

  return `${baseUrl}/api/v1/media/${trimmed}`;
}

export interface SavedUploadResult {
  key: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
}

export async function saveUploadedFile(
  file: File,
  subdir: string,
  options?: { uploadDir?: string; maxUploadMb?: number },
): Promise<SavedUploadResult> {
  const maxBytes = (options?.maxUploadMb ?? env.CORE_MAX_UPLOAD_MB) * 1024 * 1024;
  if (file.size <= 0) {
    throw new Error('Uploaded file is empty');
  }
  if (file.size > maxBytes) {
    throw new Error(
      `Uploaded file exceeds maximum allowed size of ${options?.maxUploadMb ?? env.CORE_MAX_UPLOAD_MB} MB`,
    );
  }

  const ext = ALLOWED_MIME_EXTENSIONS[file.type];
  if (!ext) {
    throw new Error(`Unsupported file MIME type: ${file.type || 'unknown'}`);
  }

  const safeSubdir = subdir.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeSubdir) {
    throw new Error('Invalid upload subdirectory');
  }

  const uploadRoot = options?.uploadDir ?? env.RESOLVED_UPLOAD_DIR;
  const targetDir = path.join(uploadRoot, safeSubdir);
  await fs.mkdir(targetDir, { recursive: true });

  const filename = `${newUuidV7()}${ext}`;
  const fullPath = path.join(targetDir, filename);
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(fullPath, buffer);

  return {
    key: `local/${safeSubdir}/${filename}`,
    filename,
    originalName: path.basename(file.name || filename),
    mimeType: file.type,
    size: file.size,
  };
}
