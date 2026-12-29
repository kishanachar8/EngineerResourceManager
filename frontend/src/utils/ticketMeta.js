export const STATUS_COLUMNS = [
  { id: 'Todo', label: 'Todo', color: '#64748b' },
  { id: 'In Progress', label: 'In Progress', color: '#1264a3' },
  { id: 'In Review', label: 'In Review', color: '#8b5cf6' },
  { id: 'Blocked', label: 'Blocked', color: '#e01e5a' },
  { id: 'Done', label: 'Done', color: '#007a5a' },
];

export const STATUS_LIST = STATUS_COLUMNS.map((c) => c.id);

export const ISSUE_TYPES = [
  { id: 'Task', label: 'Task', icon: '☑', color: '#1264a3', bg: 'rgba(18, 100, 163, 0.12)' },
  { id: 'Bug', label: 'Bug', icon: '🐞', color: '#e01e5a', bg: 'rgba(224, 30, 90, 0.12)' },
  { id: 'Story', label: 'Story', icon: '📘', color: '#007a5a', bg: 'rgba(0, 122, 90, 0.12)' },
  { id: 'Feature', label: 'Feature', icon: '⚡', color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.12)' },
  { id: 'Chore', label: 'Chore', icon: '🔧', color: '#b45309', bg: 'rgba(180, 83, 9, 0.12)' },
];

export const PRIORITIES = [
  { id: 'Critical', label: 'Critical', icon: '▲▲', color: '#e01e5a', bg: 'rgba(224, 30, 90, 0.12)' },
  { id: 'High', label: 'High', icon: '▲', color: '#c2410c', bg: 'rgba(234, 88, 12, 0.12)' },
  { id: 'Medium', label: 'Medium', icon: '■', color: '#b45309', bg: 'rgba(236, 178, 46, 0.18)' },
  { id: 'Low', label: 'Low', icon: '▼', color: '#007a5a', bg: 'rgba(0, 122, 90, 0.12)' },
];

export function getIssueTypeMeta(type) {
  return ISSUE_TYPES.find((t) => t.id === type) || ISSUE_TYPES[0];
}

export function getPriorityMeta(priority) {
  return PRIORITIES.find((p) => p.id === priority) || PRIORITIES[2];
}

export function getStatusMeta(status) {
  return STATUS_COLUMNS.find((s) => s.id === status) || STATUS_COLUMNS[0];
}

export function getInitials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';
}

const AVATAR_COLORS = [
  '#1264a3', '#007a5a', '#7c3aed', '#c2410c', '#0e7490', '#be185d', '#4f46e5', '#b45309',
];

export function getAvatarColor(seed = '') {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

const LABEL_PALETTE = [
  { bg: 'rgba(18, 100, 163, 0.12)', color: '#1264a3' },
  { bg: 'rgba(124, 58, 237, 0.12)', color: '#7c3aed' },
  { bg: 'rgba(0, 122, 90, 0.12)', color: '#007a5a' },
  { bg: 'rgba(217, 119, 6, 0.14)', color: '#b45309' },
  { bg: 'rgba(224, 30, 90, 0.12)', color: '#e01e5a' },
  { bg: 'rgba(14, 116, 144, 0.12)', color: '#0e7490' },
];

export function getLabelStyle(label = '') {
  let hash = 0;
  const s = label.toLowerCase();
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 33 + s.charCodeAt(i)) >>> 0;
  }
  const c = LABEL_PALETTE[hash % LABEL_PALETTE.length];
  return { background: c.bg, color: c.color };
}

export function getUtcDateKey(dateVal = new Date()) {
  const dt = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(0, 10);
}

export function isTaskOverdue(task, todayKey = getUtcDateKey()) {
  if (!task?.dueDate || task.status === 'Done') return false;
  const dueKey = getUtcDateKey(task.dueDate);
  return Boolean(dueKey && todayKey && dueKey < todayKey);
}

export function formatShortDate(dateVal) {
  if (!dateVal) return '';
  return new Date(dateVal).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
