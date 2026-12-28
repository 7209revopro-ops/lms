# LMS admin design guide

The parts every redesigned admin page is built from. They live in
`admin/src/components/kit` and are imported from `@/components/kit`.
See them all on made-up data at `/design` when running the admin in
development (in production it only says "not found").

## Rules

- The whole portal wears the kit: `<body class="kit" data-theme>` holds the
  colours, and a page needs no wrapper. `KitRoot` only gives a full page its
  background (used by `/design`).
- Colours come from the `k-*` Tailwind names (`bg-k-card`, `text-k-mute`).
  Never write a colour code in a page. Values, light and dark: `kit.css`.
- Light is the starting theme. The choice is kept per browser and set before
  the first paint (`theme-script.ts`), so the page never flashes.
- One `main` button per screen. `destroy` only inside a `KConfirm`.
- A status always has its word, never colour alone: green done, amber needs
  attention, red a problem, blue coming up, grey inactive.
- Never the browser's `confirm()` or `alert()`. In a handler:
  `if (!await ask('Delete it? This cannot be undone.', 'Delete')) return`. The
  first question is the heading. In a component, `KConfirm`. For a result or a
  failure, `useToast()`.
- The logo is `KLogo` (`full` for the whole name). It has no background and
  picks its own colours in light and dark. Files: `public/{mark,logo}-*.png`.
- A row's less used actions go in a `KMenu`, at most two buttons beside it.

## The table (`DataGrid`)

Every list uses it. People can:

- drag a heading to move the column, drag its edge to size it, double click
  the edge to fit it;
- open the heading's menu to sort, filter by condition or by ticked values,
  freeze and hide;
- move with the arrow keys; edit with a double click, Enter, F2, the pencil or
  by typing; Enter saves and goes down, Tab saves and goes right, Escape
  leaves; undo the last save.

The layout is remembered per table and browser. Filters are not.

For the page that uses it:

- **Load the rows with `useServerRows`** (`components/kit/server-rows.ts`) and pass the result as `server`. It asks for one page at a time. Sorting, filtering, a column's menu, Export and "All" need every row, so then it fetches the rest, up to 5,000.
- The page is in the address bar, the page size is remembered per table (25, 50, 100, All). A second table on a page needs its own `pageKey`.
- Its `queryKey` starts with the key the page's mutations invalidate. Search and filters the server knows go in `params`; `read` is for a route that does not answer `{ data: [], meta }`.
- A list that is not a table (assignment cards, the support inbox) puts `<KPager>` under itself, with the same `server`.
- On the server a route gives pages only when `per_page` is sent (`pageAsked`, `utils/response.ts`), so older callers get the whole list as before.
- `rows` instead of `server` is for short lists, and for those the CS Portal or a calendar sends whole.
  It reads up to 5,000 and reports the full `total`.
- Give it **every** row. It filters and sorts what it is given. If the API
  returned only some, pass `total` so the table says so.
- `value` is what is sorted and compared, `text` the words shown and ticked,
  `cell` how it is drawn. Dates are `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` in the
  academy's own time.
- A column can be edited only when given `edit`. `save` calls the page's normal
  API, resolves once the rows carry the new value, and throws an `Error` with
  words for the person when refused.
- Do **not** give `edit` to anything that sends a message, moves money, frees or
  takes a seat, or changes access. Those keep their own form or confirmation.
- `id` names the saved layout. Do not change it between releases.

The rules have tests: `node --test src/components/kit/grid-logic.test.mjs`

## The menu, top bar and Dashboard

- **Who may open a page** is decided in `components/layout/navAccess.ts`, for
  the old and the new menu alike. **Where it sits** is `navGroups.ts`. A new
  page needs both; one missing from the groups shows under "More", so it can
  not get lost. `bun test src/components/layout` checks every role.
- Pages that belong together share one menu item and show as tabs. Each keeps
  its own address.
- `REDESIGNED` in `app/(dashboard)/layout.tsx` lists pages made of kit blocks
  alone; they get the spacing between blocks from the layout.
- Search (`GlobalSearch.tsx`) lists only what `menuFor` allows the person.
- `oldFrame` in `ui.store.ts` is each person's choice of old or new menu, kept
  per browser. To retire the old one, delete it with `AdminSidebar`,
  `AdminTopbar` and `OldDashboard`.
- Dashboard boxes ask only for what the role may see. A failed request says so;
  it never shows as zero.
- Never add up money across academies: Dubai is AED, Bangalore INR.
- `BarSeries` is the chart for one measure over time.

## Movement and phones

- Movement is framer-motion, with the two springs in `kit/motion.tsx` (`SPRING`,
  and `GLIDE` for panels). `KRise` brings a block in. `KitRoot` turns movement
  off for people whose device asks for less of it.
- Below 768px `KPopover`, `KDialog`, its `side` panel and `KConfirm` are all
  drawers from the bottom: pull down, press outside, or Escape to close. Pages
  do nothing for this. Give a `KPopover` whose content has its own heading
  `headed`.
- Below 1024px the menu is the bottom dock (`AppDock`): four pages, chosen by
  role in `dockFor`, and Menu. `--dock` is the height it takes. Anything fixed
  to the bottom, or as tall as the screen, must allow for it:
  `calc(... - var(--dock, 0px))`.
- Below 640px a `DataGrid` row is a short card: its name and status on top,
  the first four filled-in values, the rest behind "More", and the `actions`
  column along the bottom. Empty values are left out. A page that needs its
  own card passes `phoneCard`, and `phoneGroup` for a heading wherever its
  value changes (Live Classes: a card per class under the day's heading).
- Filters beyond the search go inside `<KFilters on={howManyAreSet}>`. On a
  wide screen they stand in the row as before; on a phone one "Filters"
  button opens them in a drawer. Give the search
  `max-sm:min-w-[150px] max-sm:flex-1` so it shares the line with the button.
- Number tiles (`StatTiles`, `Tiles`) are one slim row on a phone. A page
  header has room for one button there: put the others in a `KMenu`.
- `PageFade` changes opacity only. Do not add movement to it: a transform would
  trap the older pages' own pop-ups inside the page.
- `kit.css` also draws every `k-sheet` pop-up as a `KDialog` is drawn: the same
  frame and shade, 10px fields on the card colour, plain 13px labels in place of
  small capitals, and the kit's corners on buttons (this project's `rounded-xl`
  is 20px, a pill). Write labels and titles in sentence case.
- Older pop-ups drawn by a page itself carry the class `k-sheet` on their
  full-screen layer, and dropdowns `k-menu`. `page-popups.tsx` and `kit.css`
  make those drawers on phones too, and give all of them Escape, focus inside
  and focus back. New ones should be `KDialog` and `KPopover`.

## Signing in

`components/auth/AuthShell.tsx` is the frame of the sign-in, forgot, reset and
single sign-on pages, with the shared field and button looks. `PasswordInput`
has the show and hide button.
