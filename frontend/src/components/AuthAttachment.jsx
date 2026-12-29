import { useState, useEffect } from 'react';
import api from '../api/client';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

function fileIcon(mimeType) {
  if (!mimeType) return '📎';
  if (IMAGE_TYPES.has(mimeType)) return '🖼';
  if (mimeType === 'application/pdf') return '📄';
  if (mimeType.startsWith('video/')) return '🎬';
  if (mimeType.startsWith('audio/')) return '🎵';
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel') || mimeType === 'text/csv') return '📊';
  if (mimeType.includes('word') || mimeType.includes('document')) return '📝';
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) return '📋';
  if (mimeType.includes('zip')) return '🗜';
  return '📎';
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizeProtectedUrl(url = '') {
  if (url.startsWith('/uploads/')) {
    return `/api/files/${url.slice('/uploads/'.length)}`;
  }
  return url;
}

export default function AuthAttachment({ file }) {
  const isImage = IMAGE_TYPES.has(file.mimeType);
  const endpoint = normalizeProtectedUrl(file.url);
  const [blobUrl, setBlobUrl] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!isImage || !endpoint) return;
    let cancelled = false;
    let created = null;

    api.get(endpoint, { responseType: 'blob' })
      .then((res) => {
        if (cancelled) return;
        created = URL.createObjectURL(res.data);
        setBlobUrl(created);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });

    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [endpoint, isImage]);

  const handleDownload = async (e) => {
    e.preventDefault();
    try {
      const res = await api.get(endpoint, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name || 'attachment';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setError(true);
    }
  };

  if (isImage) {
    if (error) {
      return <div className="msg-file-card">⚠ Could not load image: {file.name}</div>;
    }
    return (
      <div className="msg-img-wrap">
        {blobUrl ? (
          <a href={blobUrl} target="_blank" rel="noreferrer" download={file.name}>
            <img src={blobUrl} alt={file.name} className="msg-img" />
          </a>
        ) : (
          <div className="msg-file-card" style={{ opacity: 0.7 }}>Loading {file.name}…</div>
        )}
        <div className="msg-img-name">{file.name}</div>
      </div>
    );
  }

  return (
    <a href="#download" onClick={handleDownload} className="msg-file-card">
      <span className="msg-file-icon">{fileIcon(file.mimeType)}</span>
      <div className="msg-file-info">
        <span className="msg-file-name">{file.name}</span>
        <span className="msg-file-size">{error ? 'Failed to download' : formatBytes(file.size)}</span>
      </div>
      <span className="msg-file-download" title="Download">↓</span>
    </a>
  );
}
