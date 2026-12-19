import { useEffect } from './stash';

export function usePluginTitle(plugin: string, page?: string) {
  const title = [page, plugin, 'Stash'].filter(Boolean).join(' — ');
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => {
      // A new route may have already set its own title.
      if (document.title === title) document.title = previous;
    };
  }, [title]);
}

export function useUnloadWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}
