export function parentRoute(pathname, home = '/') {
  const parts = pathname.split('/').filter(Boolean);
  return parts.length > 1 ? `/${parts.slice(0, -1).join('/')}` : home;
}

/** Only entries observed inside this mounted app are safe Back destinations. */
export function createAppHistory(location) {
  let entries = [location];
  let index = 0;
  return {
    observe(next, type) {
      if (entries[index]?.key === next.key) { entries[index] = next; return; }
      const known = entries.findIndex((entry) => entry.key === next.key);
      if (type === 'POP' && known >= 0) index = known;
      else if (type === 'PUSH') { entries = entries.slice(0, index + 1); entries.push(next); index += 1; }
      else { entries[index] = next; }
    },
    get current() { return entries[index]; },
    back() {
      if (index === 0) return false;
      index -= 1;
      return true;
    },
  };
}
