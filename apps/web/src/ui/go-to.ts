const TRIES = 20;

/** Shows a setting on a screen and puts the cursor in it, also when that screen or the fold around it still has to open. */
export function goTo(screen: string, id: string, tries = TRIES): void {
  const found = document.getElementById(id);
  if (!found) {
    if (location.hash !== `#${screen}`) location.hash = screen;
    if (tries) setTimeout(() => goTo(screen, id, tries - 1), 50);
    return;
  }
  const fold = found.closest('details');
  if (fold) fold.open = true;
  found.scrollIntoView({ block: 'center' });
  found.focus({ preventScroll: true });
}
