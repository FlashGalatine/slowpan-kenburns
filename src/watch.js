export function debounce(fn, quiet = 250, limit = 2000) {
  let trailing, deadline;
  function cancel() {
    clearTimeout(trailing);
    clearTimeout(deadline);
    deadline = null;
  }
  function run() { cancel(); fn(); }
  function schedule() {
    deadline ??= setTimeout(run, limit);
    clearTimeout(trailing);
    trailing = setTimeout(run, quiet);
  }
  schedule.cancel = cancel;
  return schedule;
}

// One independent subscription per path. A failed recursive watch stays in
// polling mode until the directory changes. Links always need a target poll.
export function monitor({ watchPath, refresh, log, pollMs = 10000 }) {
  const schedule = debounce(refresh);
  let handle, poll, identity, failed;
  function polling(needed) {
    if (needed) poll ??= setInterval(refresh, pollMs);
    else { clearInterval(poll); poll = null; }
  }
  function close() {
    identity = null;
    schedule.cancel();
    polling(false);
    handle?.close();
    handle = null;
    failed = false;
  }
  function fallback(err) {
    log(`Watch unavailable (${err.message}). Polling every ${pollMs / 1000} s.`);
    failed = true;
    handle?.close();
    handle = null;
    polling(true);
  }
  function arm(key, linked = false) {
    if (identity !== key) {
      close();
      identity = key;
      if (key !== null) {
        try {
          const current = watchPath(schedule);
          handle = current;
          current.on('error', err => { if (current === handle) fallback(err); });
        } catch (err) { fallback(err); }
      }
    }
    polling(key !== null && (linked || failed));
  }
  return { arm, close };
}
