import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { storage } from '../firebase';
import imageCompression from 'browser-image-compression';
import { getFirebaseIdToken } from './authFetch';

export interface UploadedFileResult {
  url: string;
  fileName: string;
  fileType: string;
  fileSize: number;
}

/**
 * Uploads any letter/document file (PDF, JPG/PNG, DOC/DOCX) and returns rich metadata
 * so letters can be previewed inline and downloaded with original filenames.
 */
export async function uploadDocumentFile(
  file: File | Blob,
  _path: string,
  _userId: string,
  onProgress?: (progress: number) => void
): Promise<UploadedFileResult> {
  let fileToUpload = file;
  const originalName =
    file instanceof File
      ? file.name
      : `scan_${Date.now()}.${file.type?.includes('pdf') ? 'pdf' : 'jpg'}`;
  const originalType = file.type || 'application/octet-stream';

  if (file.type && file.type.startsWith('image/') && file.type !== 'image/gif') {
    try {
      const options = {
        maxSizeMB: 1.2,
        maxWidthOrHeight: 1600,
        useWebWorker: true,
      };
      if (file instanceof File) {
        fileToUpload = await imageCompression(file, options);
      }
    } catch (error) {
      console.warn('Image compression failed, uploading original:', error);
    }
  }

  const idToken = await getFirebaseIdToken();

  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', fileToUpload, originalName);

    const xhr = new XMLHttpRequest();

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        const progress = Math.round((event.loaded / event.total) * 100);
        onProgress(progress);
      }
    });

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const response = JSON.parse(xhr.responseText);
          if (onProgress) onProgress(100);
          resolve({
            url: response.url,
            fileName: response.filename || originalName,
            fileType: response.mimeType || originalType,
            fileSize: response.size || fileToUpload.size,
          });
        } catch {
          reject(new Error('Respon server tidak valid saat mengunggah berkas'));
        }
      } else {
        let errorMessage = xhr.responseText || xhr.statusText;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.error) errorMessage = parsed.error;
        } catch {}
        reject(new Error(`Gagal mengunggah berkas: ${errorMessage}`));
      }
    });

    xhr.addEventListener('error', () => {
      reject(new Error('Koneksi terputus saat mengunggah berkas'));
    });

    xhr.open('POST', '/api/media/upload');
    if (idToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    }
    xhr.send(formData);
  });
}

/**
 * Uploads a media file via the server API (Cloudinary) with local fallback.
 * @param onProgress Optional callback to report upload progress (0-100)
 */
export async function uploadMedia(
  file: File | Blob, 
  path: string, 
  userId: string,
  onProgress?: (progress: number) => void
): Promise<string> {
  const result = await uploadDocumentFile(file, path, userId, onProgress);
  return result.url;
}
