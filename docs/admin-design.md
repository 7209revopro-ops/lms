# LMS admin design guide

The parts every redesigned admin page is built from. They live in
`admin/src/components/kit` and are imported from `@/components/kit`.
See them all on made-up data at `/design` when running the admin in
development (in production it only says "not found").

## Rules

- Wrap a redesigned page in `<KitRoot>`. Outside it nothing changes, so old
  and new pages can live side by side.
- Colours come from the `k-*` Tailwind names (`bg-k-card`, `text-k-mute`).
  Never write a colour code in a page. Values, light and dark: `kit.css`.
- Light is the starting theme. The choice is kept per browser.
- One `main` button per screen. `destroy` only inside a `KConfirm`.
- A status always has its word, never colour alone: green done, amber needs
  attention, red a problem, blue coming up, grey inactive.
- Use `KConfirm`, never the browser's `confirm()`. Say what will happen.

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
