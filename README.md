# spread-ui

A Vue 3 + [Buefy](https://buefy.org/) front end for [spreadsheet-api](../spreadsheet-api): upload a spreadsheet, shape its columns into the JSON you want, and publish the rows as a queryable endpoint. It exposes the mapping options of the core [spreadsheet-to-json](https://crates.io/crates/spreadsheet-to-json) library as form widgets.

## What it does

1. **Upload.** A drop zone takes one file (`xlsx`, `xlsm`, `xls`, `xlsb`, `ods`, `csv`, `tsv`, `ssv`). Before anything is sent the file is checked: its extension, its size, and whether its first bytes fit the format (a workbook must be a zip or OLE container, delimited text must be UTF-8 text). See `src/lib/uploadRules.ts`. Signed in, a file can also be loaded from a URL: a direct link to a spreadsheet, or a share link from Google Sheets, Office 365, Nextcloud or Dropbox, which has to be public (anyone with the link can view).
2. **Preview.** Each non-empty worksheet gets a tab and a table of its first rows, as read. A menu above the table sets how many: 10, 30, 50, 100, 250, 500 or 1000 (the API's `?rows=`; its own list from `GET /mapping/options` is used when it gives one). The JSON preview follows the same number.
3. **Map columns.** The table is always on show; the Groups, Filter and Sheet settings tabs above it each open in an overlay over it. Clicking a column heading opens its settings in an overlay hung from that heading (clicking it again, Esc or a click elsewhere closes them): leave it out, rename it or give it a path (`size.width`, `tags[]`), and cast it (text, whole or decimal numbers with 1 to 8 places and an optional decimal comma, yes/no values in three modes, five date and time styles, lists with a separator and item type, or any format string of the library), plus a default, the required / filterable / sortable / searchable flags and a description.
4. **Group columns.** Ticking two or more headings groups them into a nested object, a list of values, or a list of objects (the library's `Object`, `PlainArray` and `Array` key segments). Pattern rules do the same for every column with part of its name in common, whether the start (`sales_[year]` → `sales[].{year}{amount}`), the end (`{fuel}_price` → `price.{fuel}`) or both (`{fuel}_price_note_{n}` → `price_{fuel}`). The API reports the patterns it finds in the column names, and each is one click to add; a rule typed by hand completes from them, offers the shapes that suit it, and shows the columns it matches and the JSON they become. A raw key segment tree can be typed for anything else. Leaving columns out takes one click: the eye on a heading, "Leave out" for the ticked columns, or "Leave these columns out" as where a pattern rule sends its columns (`*_note`).
5. **Sheet options and filter.** Header row, header rows, data start, column naming, date style, decimal comma, row cap; drop nulls, drop unmapped columns, drop nested paths, primary key; and a filter on the rows to import, as conditions, text or a rule tree.
6. **Live JSON.** The output of the first rows is fetched again (`PATCH /datasets/{id}/configure?dry_run=true`) about half a second after any setting changes, and shown in [vue3-json-viewer](https://github.com/qiuquanwu/vue3-json-viewer) beside the mapping document and the JSON Schema of a row. Problems the API reports are shown against the column that caused them.
7. **Publish.** Saves the mapping, imports every row, and links to the endpoint (`GET /datasets/{id}`) with a few ready-made queries and the export downloads.

Once signed in, a **Datasets** link in the navbar lists what the account has imported, newest first: rows, when it was uploaded, how long it is kept, the file it came from, and links to its rows, a JSON download and its address. While the API still has the source file, "Edit settings" opens the dataset in the converter with the settings saved for it, to change and publish again. "Add rows" takes a further file for the dataset: it is previewed with the dataset's settings, each worksheet says how it compares (fields missing, new or of another type, and whether the primary key can be matched), and publishing adds its rows, updating those with the same primary key where one is set under Sheet settings. "Reuse settings" starts a new dataset from the same settings. A click on the date heading turns the order round, and a switch adds uploads that were never published and imports since replaced or expired.

The file and mapping being worked on are kept in `localStorage`, so a reload returns to them for as long as the API still holds the upload.

## Stack

- Vue 3 (`<script setup>`, TypeScript), Vite
- Buefy 3 + Bulma 1 for widgets and styling, Material Design Icons
- Pinia: a `preferences` store (API address, colour scheme, preview options) and a `workspace` store (the upload, each sheet's mapping draft, the live preview, publishing)
- Vue Router: Convert and Settings
- Axios for HTTP (`src/api/client.ts`)

`src/lib/mapping.ts` is the centre: the mapping as the widgets edit it, and its translation to and from the API's mapping document, which lists only overrides. All app styling is in `src/styles/global.css`, keyed on semantic class names listed at its top; the components carry no `<style>` blocks.

## Development

```bash
npm install
npm run dev
```

The dev server listens on <http://localhost:5175>. The app talks to the API at `VITE_API_BASE`, set in a `.env` file (see `.env.example`) and read when the app is built or the dev server starts; it may include a path, as in `https://example.org/api/`. Without it the address is `http://localhost:3765`. A visitor can point their own browser elsewhere under **Settings**; only such an override is remembered, so a rebuilt site with a new address takes effect for everyone else. Without `CORS_ORIGINS` set, the API accepts requests from any origin, so no proxy is needed.

Where the API offers sign-in (demo mode with a GitHub or Google client set up), a guest sees a **Sign in** link in the navbar and in the notice above a worksheet; it returns to the page they were on. Signed in, the navbar shows their name and **Sign out**. The session cookie only reaches the API when the site and the API share an origin, as in `https://example.org` and `https://example.org/api/`.

A column's settings have **Leave out of rows where it is empty** (`omit_empty` in the mapping): the key is dropped from a row whose cell is blank or cannot be read as the column's type, and for text also where it is an empty string.

The privacy policy at `/privacy` (`src/views/PrivacyView.vue`, loaded only when visited and linked from the footer) names who runs the site and a contact address from `VITE_SITE_OPERATOR` and `VITE_CONTACT_EMAIL`. Its retention periods repeat the API's guest and registered plan limits, so change the page when those change.

```bash
npm run build   # type-check (vue-tsc) + production build
```

## What the API must allow

Everyone is anonymous for now, and what an anonymous caller may do is decided by the API, not here. The app reads the caller's plan from `GET /auth/me` and follows it:

- **Upload size.** The app's own limit is 5 MB (`VITE_MAX_UPLOAD_MB`); the API's limit for the caller applies when it is lower. In the API's `demo` mode guests get `GUEST_MAX_UPLOAD_SIZE`, which defaults to 2 MB.
- **Mapping.** Renaming, casting, grouping and filtering need the `custom_schema` feature on the caller's plan, and primary keys need `links`. The API's guest plan has neither: guests may only change how the sheet is read. Without `custom_schema` the app says so and disables those widgets.

For local development, the API's service mode with a default identity gives every request the full plan:

```bash
AUTH_MODE=service DEFAULT_USER_REF=local MAX_UPLOAD_SIZE=5MB cargo run --release
```

## Not covered yet

- Sign-in and upload history (`/auth/{provider}/login`, `GET /datasets`).
- Custom date-parsing patterns (`dt:%d/%m/%Y`): spreadsheet-to-json 0.5 accepts the format but does not apply it, so there is no widget for it. It can still be typed as a custom format.
- Source options at upload time (the `source` multipart field): they are set after the upload instead.
