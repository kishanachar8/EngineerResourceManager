import { useState, useEffect, useRef } from 'react';
import axios from 'axios';

export default function CommandPalette({ open, onClose, tabs = [], onTabChange, onToggleTheme, onSelectResult }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState({ engineers: [], tasks: [], groups: [] });
  const [loading, setLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setResults({ engineers: [], tasks: [], groups: [] });
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setResults({ engineers: [], tasks: [], groups: [] });
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const { data } = await axios.get(`/api/search?q=${encodeURIComponent(q)}`);
        setResults(data);
        setSelectedIdx(0);
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  const qLower = query.trim().toLowerCase();
  const actionItems = [
    ...tabs
      .filter((t) => !qLower || t.label.toLowerCase().includes(qLower))
      .map((t) => ({
        key: `nav-${t.id}`,
        group: 'Navigation',
        icon: t.icon,
        title: `Go to ${t.label}`,
        sub: 'Switch view',
        run: () => onTabChange?.(t.id),
      })),
    ...(!qLower || 'dark mode light theme toggle'.includes(qLower)
      ? [{
          key: 'act-theme',
          group: 'Actions',
          icon: '🌓',
          title: 'Toggle Light / Dark Theme',
          sub: 'Appearance',
          run: () => onToggleTheme?.(),
        }]
      : []),
  ];

  const flat = [
    ...results.tasks.map((t) => ({
      key: `task-${t._id}`,
      group: 'Tasks',
      icon: '✓',
      title: `${t.ticketNumber} · ${t.title}`,
      sub: `${t.status} · ${t.priority}${t.assignedTo?.name ? ` · ${t.assignedTo.name}` : ''}`,
      run: () => (onSelectResult ? onSelectResult({ type: 'task', item: t }) : onTabChange?.('tasks')),
    })),
    ...results.engineers.map((e) => ({
      key: `eng-${e._id}`,
      group: 'Engineers',
      icon: '⚙',
      title: e.name,
      sub: `${e.role} · ${e.status}`,
      run: () => (onSelectResult
        ? onSelectResult({ type: 'engineer', item: e })
        : onTabChange?.(tabs.some((t) => t.id === 'engineers') ? 'engineers' : 'dashboard')),
    })),
    ...results.groups.map((g) => ({
      key: `grp-${g._id}`,
      group: 'Chat',
      icon: g.type === 'project' ? '🗂' : '#',
      title: g.name,
      sub: g.projectName || g.type,
      run: () => (onSelectResult ? onSelectResult({ type: 'group', item: g }) : onTabChange?.('chat')),
    })),
    ...actionItems,
  ];

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && flat[selectedIdx]) {
      e.preventDefault();
      flat[selectedIdx].run();
      onClose();
    }
  };

  let lastGroup = '';

  return (
    <div className="modal-overlay cmd-overlay" onClick={onClose}>
      <div className="cmd-palette" role="dialog" aria-modal="true" aria-label="Command Palette" onClick={(e) => e.stopPropagation()} onKeyDown={handleKeyDown}>
        <div className="cmd-input-wrap">
          <span className="cmd-search-icon">⌕</span>
          <input
            ref={inputRef}
            className="cmd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search engineers, tasks (ERM-0001), channels, or jump to..."
          />
          <kbd className="cmd-kbd">ESC</kbd>
        </div>

        <div className="cmd-results">
          {loading && <div className="cmd-empty">Searching…</div>}
          {!loading && flat.length === 0 && (
            <div className="cmd-empty">No matching results for &ldquo;{query}&rdquo;</div>
          )}
          {!loading && flat.map((item, idx) => {
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <div key={item.key}>
                {showGroup && <div className="cmd-group-label">{item.group}</div>}
                <button
                  type="button"
                  className={`cmd-item ${idx === selectedIdx ? 'selected' : ''}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => { item.run(); onClose(); }}
                >
                  <span className="cmd-item-icon">{item.icon}</span>
                  <div className="cmd-item-text">
                    <span className="cmd-item-title">{item.title}</span>
                    <span className="cmd-item-sub">{item.sub}</span>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
        <div className="cmd-footer">
          <span>↑↓ Navigate</span>
          <span>↵ Open</span>
          <span>ESC Close</span>
        </div>
      </div>
    </div>
  );
}
