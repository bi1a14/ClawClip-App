const jsonHeaders = { 'Content-Type': 'application/json' };

async function request(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: body !== undefined ? jsonHeaders : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Could not reach the local ClawClip server. Is it still running?');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function mediaUrl(projectId, relPath) {
  if (!relPath) return '';
  return `/media/${projectId}/${String(relPath)
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')}`;
}

/** Upload with progress + abort support. Returns { promise, abort }. */
export function uploadProject(file, { onProgress } = {}) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    xhr.open('POST', '/api/projects/upload');
    xhr.responseType = 'text';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.project) resolve(data.project);
      else reject(new Error(data?.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Is ClawClip still running?'));
    xhr.onabort = () => {
      const err = new Error('Upload cancelled.');
      err.aborted = true;
      reject(err);
    };
    const fd = new FormData();
    fd.append('video', file, file.name);
    xhr.send(fd);
  });
  return { promise, abort: () => xhr.abort() };
}

/** Upload an optional project asset (B-roll image/video or watermark logo). */
export function uploadAsset(projectId, file, { onProgress } = {}) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    xhr.open('POST', `/api/projects/${projectId}/assets`);
    xhr.responseType = 'text';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.asset) resolve(data.asset);
      else reject(new Error(data?.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Is ClawClip still running?'));
    const fd = new FormData();
    fd.append('asset', file, file.name);
    xhr.send(fd);
  });
  return { promise, abort: () => xhr.abort() };
}

export const api = {
  getSystem: () => request('/api/system'),
  getSettings: () => request('/api/settings'),
  saveSettings: (settings) => request('/api/settings', { method: 'PUT', body: settings }),
  getStorage: () => request('/api/storage'),
  cleanupStorage: () => request('/api/storage/cleanup', { method: 'POST', body: {} }),

  listProjects: () => request('/api/projects'),
  getProject: (id) => request(`/api/projects/${id}`),
  createFromUrl: (url) => request('/api/projects/url', { method: 'POST', body: { url } }),
  createDemo: () => request('/api/demo', { method: 'POST', body: {} }),
  renameProject: (id, name) => request(`/api/projects/${id}`, { method: 'PATCH', body: { name } }),
  patchProject: (id, patch) => request(`/api/projects/${id}`, { method: 'PATCH', body: patch }),
  deleteProject: (id) => request(`/api/projects/${id}`, { method: 'DELETE' }),
  retryProject: (id) => request(`/api/projects/${id}/retry`, { method: 'POST', body: {} }),

  uploadAsset: (projectId, file, opts) => uploadAsset(projectId, file, opts).promise,
  listAssets: (projectId) => request(`/api/projects/${projectId}/assets`),
  deleteAsset: (projectId, file) =>
    request(`/api/projects/${projectId}/assets/${encodeURIComponent(file)}`, { method: 'DELETE' }),

  findClips: (id) => request(`/api/projects/${id}/find-clips`, { method: 'POST', body: {} }),
  addClip: (id, payload) => request(`/api/projects/${id}/clips`, { method: 'POST', body: payload || {} }),
  patchClip: (projectId, clipId, patch) =>
    request(`/api/projects/${projectId}/clips/${clipId}`, { method: 'PATCH', body: patch }),
  deleteClip: (projectId, clipId) =>
    request(`/api/projects/${projectId}/clips/${clipId}`, { method: 'DELETE' }),
  renderClip: (projectId, clipId) =>
    request(`/api/projects/${projectId}/clips/${clipId}/render`, { method: 'POST', body: {} }),
  renderAll: (projectId) => request(`/api/projects/${projectId}/render-all`, { method: 'POST', body: {} }),
  revealExport: (projectId, clipId) =>
    request(`/api/projects/${projectId}/clips/${clipId}/reveal`, { method: 'POST', body: {} }),
};

export default api;
