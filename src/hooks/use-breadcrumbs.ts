import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { flushBreadcrumbs, hydrateBreadcrumbs, recordBreadcrumb } from '@/lib/breadcrumbs';

export function useBreadcrumbs(): void {
  const pathname = usePathname();

  useEffect(() => {
    recordBreadcrumb('app.launch');
    void hydrateBreadcrumbs();
    const subscription = AppState.addEventListener('change', (nextState) => {
      recordBreadcrumb(`appstate.${nextState}`);
      if (nextState === 'background') void flushBreadcrumbs();
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (pathname) {
      recordBreadcrumb(/^[a-z0-9/()_-]+$/i.test(pathname) ? `nav.${pathname}` : 'nav.other');
    }
  }, [pathname]);
}
