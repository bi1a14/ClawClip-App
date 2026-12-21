import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from './api.js';
import Dashboard from './components/Dashboard.jsx';
import Workspace from './components/Workspace.jsx';
import ImportModal from './components/ImportModal.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import { Toasts } from './components/ui.jsx';

function readRoute() {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const m = hash.match(/^project\/([a-zA-Z0-9_-]+)/);
  if (m) return { name: 'project', id: m[1] };
  return { name: 'dashboard' };
}

let toastSeq = 0;

export default function App() {
  const [route, setRoute] = useState(readRoute);
  const [system, setSystem] = useState(null);
  const [systemError, setSystemError] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [projectsError, setProjectsError] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [importState, setImportState] = useState({ open: false, tab: 'upload', initialFile: null, key: 0 });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const timersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    const t = timersRef.current.get(id);
    if (t) clearTimeout(t);
    timersRef.current.delete(id);
    setToasts((list) => list.filter((x) => x.id !== id));
  }, []);

  const toast = useCallback(
    (message, tone = 'info') => {
      const id = ++toastSeq;
      setToasts((list) => [...list.slice(-3), { id, message, tone }]);
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((list) => list.filter((x) => x.id !== id));
      }, tone === 'error' ? 6500 : 3800);
      timersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
    };
  }, []);

  const navigate = useCallback((hash) => {
    const target = hash.startsWith('#') ? hash : `#${hash}`;
    if (window.location.hash === target || (target === '#/' && !window.location.hash)) {
      setRoute(readRoute());
    } else {
      window.location.hash = target;
    }
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const refreshSystem = useCallback(async () => {
    try {
      const data = await api.getSystem();
      setSystem(data);
      setSystemError(null);
    } catch (err) {
      setSystemError(err.message || 'Could not reach the ClawClip engine.');
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const data = await api.listProjects();
      setProjects(data.projects || []);
      setProjectsError(null);
    } catch (err) {
      setProjectsError(err.message || 'Could not load projects.');
    } finally {
      setProjectsLoaded(true);
    }
  }, []);

  useEffect(() => {
    refreshSystem();
  }, [refreshSystem]);

  useEffect(() => {
    if (route.name !== 'dashboard') return undefined;
    refreshProjects();
    const timer = setInterval(() => {
      if (!document.hidden) refreshProjects();
    }, 4000);
    return () => clearInterval(timer);
  }, [route.name, route.id, refreshProjects]);

  const openImport = useCallback((tab = 'upload', initialFile = null) => {
    setImportState((s) => ({ open: true, tab, initialFile, key: s.key + 1 }));
  }, []);

  const closeImport = useCallback(() => {
    setImportState((s) => ({ ...s, open: false, initialFile: null }));
  }, []);

  const handleProjectCreated = useCallback(
    (project, message = 'Video imported — processing locally now.') => {
      setImportState((s) => ({ ...s, open: false, initialFile: null }));
      toast(message, 'success');
      refreshProjects();
      if (project?.id) navigate(`#/project/${project.id}`);
    },
    [navigate, refreshProjects, toast]
  );

  const startDemo = useCallback(async () => {
    if (demoBusy) return;
    setDemoBusy(true);
    try {
      const { project } = await api.createDemo();
      handleProjectCreated(project, 'Demo loaded — transcribing on this PC now.');
    } catch (err) {
      toast(err.message || 'Could not start the demo project.', 'error');
    } finally {
      setDemoBusy(false);
    }
  }, [demoBusy, handleProjectCreated, toast]);

  const deleteProject = useCallback(
    async (id) => {
      try {
        await api.deleteProject(id);
      } catch (err) {
        toast(err.message || 'Could not delete that project.', 'error');
        throw err;
      }
      setProjects((list) => list.filter((p) => p.id !== id));
      if (route.name === 'project' && route.id === id) navigate('#/');
      toast('Project deleted from this PC.', 'info');
      refreshProjects();
    },
    [navigate, refreshProjects, route, toast]
  );

  const saveSettings = useCallback(
    async (draft) => {
      const res = await api.saveSettings(draft);
      setSystem((prev) =>
        prev
          ? {
              ...prev,
              settings: res.settings,
              options: res.options || prev.options,
            }
          : prev
      );
      toast('Settings saved.', 'success');
      return res.settings;
    },
    [toast]
  );

  const handleProjectGone = useCallback(
    (id) => {
      setProjects((list) => list.filter((p) => p.id !== id));
      refreshProjects();
    },
    [refreshProjects]
  );

  const importModal = useMemo(
    () => (
      <ImportModal
        key={importState.key}
        open={importState.open}
        tab={importState.tab}
        initialFile={importState.initialFile}
        onClose={closeImport}
        onCreated={handleProjectCreated}
        onDemo={startDemo}
        demoBusy={demoBusy}
        ytdlpOk={Boolean(system?.capabilities?.ytdlp?.ok)}
        systemLoaded={Boolean(system)}
      />
    ),
    [importState, closeImport, handleProjectCreated, startDemo, demoBusy, system]
  );

  return (
    <div className="app-shell">
      {route.name === 'project' ? (
        <Workspace
          key={route.id}
          projectId={route.id}
          onBack={() => navigate('#/')}
          onOpenSettings={() => setSettingsOpen(true)}
          onProjectGone={handleProjectGone}
          refreshProjects={refreshProjects}
          toast={toast}
        />
      ) : (
        <Dashboard
          projects={projects}
          projectsLoaded={projectsLoaded}
          projectsError={projectsError}
          system={system}
          systemError={systemError}
          demoBusy={demoBusy}
          onOpenProject={(id) => navigate(`#/project/${id}`)}
          onOpenImport={openImport}
          onOpenSettings={() => setSettingsOpen(true)}
          onDemo={startDemo}
          onDeleteProject={deleteProject}
          onRefresh={refreshProjects}
        />
      )}

      {importModal}

      <SettingsModal
        open={settingsOpen}
        system={system}
        onClose={() => setSettingsOpen(false)}
        onSave={saveSettings}
        onRefreshSystem={refreshSystem}
        toast={toast}
      />

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
