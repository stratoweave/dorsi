// A list's filters and sort order in the URL, so that Back, a reload and a
// shared link show the list as it was. From fleetmgr (StratoWeave), without
// its snapshot of what was typed, which needs SvelteKit 3.

import { afterNavigate, replaceState } from '$app/navigation';
import { navigating, page } from '$app/state';

/** Its fields are the parameters of the URL. */
type View = Record<string, string | number | null>;

/** How long a change waits before it goes into the URL: Safari takes only
 * 100 changes of the URL in 30 s. */
const WAIT_MS = 250;

/** The view of this page's list, to read and to change. A field at its
 * default is not in the URL. Call while the component initializes. */
export function listView<V extends View>(defaults: V): V {
  const path = page.url.pathname;
  const view = $state(fromQuery(page.url.searchParams));
  const query = $derived(toQuery(view));
  /** The query in the URL. */
  let written = page.url.search;

  function fromQuery(params: Pick<URLSearchParams, 'get'>): V {
    const out: View = { ...defaults };
    for (const [name, value] of Object.entries(defaults)) {
      const text = params.get(name);
      if (text === null) continue;
      if (typeof value !== 'number') out[name] = text;
      else if (/^[1-9]\d*$/.test(text)) out[name] = Number(text);
    }
    return out as V;
  }

  function toQuery(from: V): string {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(defaults)) {
      if (from[name] !== value) params.set(name, String(from[name]));
    }
    const text = params.toString();
    return text && `?${text}`;
  }

  $effect(() => {
    if (query === written) return;
    let timer = setTimeout(write, WAIT_MS);
    function write(): void {
      // Not in the middle of a navigation: it would replace the wrong page.
      if (navigating.to) {
        timer = setTimeout(write, WAIT_MS);
        return;
      }
      written = query;
      // Shallow: the list is already loaded, only the URL changes. Works
      // with the hash router of the demo too, as the overview's ?view= does.
      const url = new URL(page.url);
      url.search = query;
      replaceState(url, page.state);
    }
    return () => clearTimeout(timer);
  });

  // A link from the list to itself replaces the view.
  afterNavigate(({ to }) => {
    if (!to || to.url.pathname !== path || to.url.search === written) return;
    written = to.url.search;
    Object.assign(view, fromQuery(to.url.searchParams));
  });

  return view;
}
