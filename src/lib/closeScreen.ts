type BackRouter = { canGoBack(): boolean; back(): void; replace(href: '/'): void };

/** Close that always gets you out: back when there's somewhere to go back to, otherwise the map. */
export function closeToMap(router: BackRouter): void {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
