# 05 Screenshots

Goal: every screenshot the articles use, taken from the local copy, checked by eye, and easy to
take again.

## Lists, not one-offs

Screenshots are described in `shots/<group>.mjs`, one file per sidebar group (`start.mjs`,
`pages.mjs`…), so all of them can be taken again after the site, the starter or Wagtail
changes:

```js
// shots/pages.mjs
export default [
  { name: 'pages/home', kind: 'site', path: '/' },                                 // the whole page
  { name: 'pages/home-hero', kind: 'site', path: '/', selector: 'main section' },  // one part of it
  { name: 'pages/admin-home-hero', page: '/', fields: ['hero_heading', 'hero_image'] },
  { name: 'pages/admin-home-search', page: '/', tab: 'Promote', panel: 'For search engines' },
  { name: 'pages/preview-home', preview: '/' },                                   // as editors preview it
  { name: 'pages/list-journal', list: ['pages', '/journal/'] },                   // the pages under one
  { name: 'pages/admin-add-article', add: ['pages.ArticlePage', '/journal/'] },
];

// shots/site.mjs
export default [
  { name: 'site/admin-footer', setting: 'site_settings.FooterSettings' },
  { name: 'site/list-redirects', path: '/admin/redirects/' },
];
```

- **Where to go, in the admin:** `path` (an admin address), `page` (a page's editor, by its
  address on the website or its id), `pageType` (the first page of a type), `add` (the form for
  a new page, shown and never saved), `snippet`, `setting` or `list` (the pages under one page,
  images, documents, a form's submissions, a snippet's items). `tab` opens a tab of the editor
  first. The dashboard when none is given.
- **What to capture:** the window, or `fields` (from one field to another, by their names in
  `model.json`), `field`, `row`, `panel` or `selector`.
- **The website:** `kind: 'site'` with a `path`, or `preview` for a page as the admin previews
  it.

`npm run kit -- help shots` explains every option. Note that a shot's `width` is the browser
window's width; `<Screen width>` in an article is how wide the picture shows.

**One picture, one shot.** When two articles need the same picture, use the same `name` in both
rather than a second shot of the same thing.

```bash
npm run shots                  # every shot
npm run shots -- pages         # the shots in shots/pages.mjs
npm run shots -- pages:admin-  # those in pages.mjs whose name, or its part after the last /, starts with admin-
npm run shots -- --list        # list them without taking them
```

Each becomes `src/assets/screens/<name>.webp`. `src/assets/screens/screens.json` records the
Wagtail version and website commit it came from. After renaming or removing a shot,
`npm run shots` lists the images no shot list names any more: delete those no article uses.

## What to capture

- **One orientation shot per article:** the whole website page, or the whole admin screen.
- **Then the parts:** a part of the page (`selector`) next to the fields that change it
  (`fields: [first, last]`, by name). On another tab, `fields` opens that tab itself.
- **A section of the form** by its heading, with `panel` (`panel: 'Hero'`), and the editor's
  side panels the same way: `panel: 'Status'`, `'Preview'`, `'Checks'` or `'Comments'`.
- **One row of an inline list, or one block of a StreamField,** with `row: ['form_fields', 0]` or
  `row: ['body', 2]` (the field's name and the row, from 0). `row` reaches only the editor's own
  lists and blocks: for a part inside a block, open it with `actions` and capture it with a
  `selector` and `grow: true`.
- **Previews.** `preview: '/about/'` is the page as editors see it after **Preview in new
  tab**, with the preview badge. `panel: 'Preview'` is the Preview panel inside the editor.
  Both show the latest draft, through the local website. The website has no edit bar or
  editing mode: editors change a page in the admin only.
- **The sign-in page,** with `signedOut: true` (with a `path`, any admin address as someone not
  signed in sees it).
- **A part of the editor by `selector`:** add `grow: true` (and `block: 'center'` when it's tall)
  so the window grows until it fits. The admin's sticky header and action bar are hidden while
  a part is captured. `pad` sets the room around a part; a part taken with only a `selector`,
  without `grow`, is captured as it is.
- **The website's fixed header:** a `selector` hides fixed bars around the part it crops, so
  crop to the header itself (`selector: 'header'`), or take a short window.
- **A long screen:** make the window taller (`height`), or cut the shot with `maxh`.
- **Menus and dialogs**, with `actions`, for example the page editor's publishing menu, the
  arrow beside **Save draft**: `[['click', 'role=button[name="More actions"]'], ['wait', 800]]`.
  - A section that starts collapsed (a block's settings, from Wagtail 7.3; any section someone
    folded) needs a click on its heading before its fields show. `fields` and `row` say so when
    the part they found is hidden.
  - For tabs, use the shot's `tab`. To click a button by its label,
    `role=button[name="Save draft" s]` or `[aria-label='…']` keep working best across
    versions.
  - To work out the clicks for a screen you haven't shot before, try them in a throwaway list
    (`shots/probe.mjs`) and look at the pictures. Then delete the list and
    `src/assets/screens/probe/`. An action that finds nothing fails the shot after 10 seconds,
    and names the step.
  - A `text=` click can land on a label that does nothing, and the shot is still taken. Look at
    it.
  - In a list with a highlighted item (a search, a chooser), readers take the highlight for the
    choice. Move it to the item the article names, for example with `['press', 'ArrowDown']`.
  - Typing (`press`, `/` in a rich text field) starts Wagtail's autosave a moment later, from
    Wagtail 7.3 (not in the editor's first few seconds). Shots block the save, and Wagtail then
    shows "Autosave is paused" at the top and "A network error occurred." beside Save draft.
    Keep the wait after the last key short, and look at the shot.
  - Something that shows only while the pointer is over it: end the actions with that `hover`
    (the kit otherwise moves the pointer away), and look at the shot.
  - A menu that opens upward from a `selector` crop is cut off: take the window, or crop to an
    element that holds both.
- **Show the state the article describes.**
  - For a draft: the sample keeps only published pages, so make a draft change on one page in
    `sample/local-data.py` (see the template).
  - For an empty field: pick a page where it's empty.
  - For history, a locked page, a page in a workflow or a form submission: the sample brings
    none, so make them in `sample/local-data.py`, or describe them in words.
  - If nothing can show it, describe it in words instead of faking it.

## Marking where to click

`mark` draws an orange ring around an element, after the shot's `actions`, for a step that
tells readers where to click:

```js
{ name: 'pages/works-grid-tab', page: '/', mark: 'role=tab[name="Works grid"]' },
{
  name: 'pages/open-home-editor',
  actions: [['click', 'role=button[name="Pages"]'], ['wait', 1000]],
  mark: ['role=button[name="Pages"]', 'role=link[name="Edit \'Home\'"]'],
  maxh: 330,
},
```

- **Only for "where to click" shots:** a tab, a sidebar entry, a pencil, a button in a menu:
  something readers may not find from the words alone. Not every shot: a ring on a shot of a
  form's fields only adds noise.
- **One thing per shot,** two when they're far apart (a menu and the item in it). Rings around
  neighbouring items run into each other.
- **Show where it sits.** Take the window at the normal width (1280), or a crop wide enough
  to show what's around it: readers look for the place, not only the thing.
- **The selector works as in `actions`:** `role=tab[name="Promote"]`;
  `role=link[name="Images" s]` (`s`: exactly that name, so not "99 Images" on the dashboard);
  `.sidebar >> role=button[name="Settings" s]` for a sidebar entry. A mark that finds nothing
  visible fails the shot, and names it.
- **The ring sits over the page:** nothing moves. It hides with its element, and the sidebar is
  hidden while a part of the admin is captured (`fields`, `row`, `panel`, a `selector` with
  `grow`): mark a sidebar entry in a window shot.
- Say once, under "About the screenshots" on the Welcome page, that an orange ring marks what to
  click.

## The editing screens at a glance

The visual index early in Getting started ([04](04-writing.md#the-editing-screens-at-a-glance-start)):
whole screens at the normal window size, shown small in the article (`<Screen … width={640} />`),
each with what opens it marked.
- **Each page type's editor:** one shot per tab, with `tab` to open it and `mark` on the same
  tab (the first tab without `tab`). `npm run coverage -- --details` lists each page type's
  tabs under `editing-screens`.

  ```js
  const tab = (name) => `role=tab[name="${name}"]`;
  { name: 'start/glance-home', page: '/', mark: tab('Content') },
  { name: 'start/glance-home-promote', page: '/', tab: 'Promote', mark: tab('Promote') },
  ```
- **The other screens:** a window shot of each, with the sidebar entry that opens it marked
  (`mark: '.sidebar >> role=link[name="Images" s]'`); for a screen under Settings, **Settings**.
  One more shot shows the Settings menu open.
- **Where the local copy can't show the live state** (Deployments has no rebuilds), use the shot
  the guide already has, cropped as it is, rather than marking a misleading one.

## The editor of a page type

Each page type's article starts with its editor ([04](04-writing.md#a-page-of-the-website-page-by-page)):
the editor on its first tab, at the normal width, with every tab showing and the first one
marked. That's the first tab's shot of the editing screens at a glance: use the same
`<Screen name>` in both places, without `width` in the article, so it shows full size there.
When the click that opens the editor isn't obvious (the pencil beside Home in the Pages menu,
as under [Marking where to click](#marking-where-to-click)), shoot it once and show it in both
places as well.

## Whose view

The local copy signs in as Alex Morgan, an administrator, so every admin shot is an
administrator's view. When a shot shows something readers in other groups don't see (Settings
in the sidebar, users, every setting), say so in its caption or the text around it
([03](03-plan.md#what-each-group-sees)).

## What can't be shown

Shots are read-only:
- the browser signs in once; after that, every request that would save, publish, delete or
  upload is blocked, autosave too. The only exception is Wagtail's preview check in preview
  shots, which reads the form to show the preview and never saves it.
- the browser can't load anything from outside this machine: the website's public domains
  (`site.url`, `site.admin` and the domains in the site's config), Wagtail's update check,
  web fonts, trackers and the forms' spam check

So a shot can open, click and look, but can't show a change being saved or published: clicking
**Save draft** or **Publish** in a shot brings up Wagtail's "A network error occurred" dialog
(with Save draft and View latest version). Show the button, or the dialog before it's
confirmed, and describe the result in words.

## Look at every one: check can't

`npm run check` reads the guide's text, not its images. Open every screenshot and check:
- it shows what the alt text says, and the part you meant is in the frame
- no dialog, message or loading spinner covers it. For a slow screen, add
  `wait: '<a selector for what should show>'`, or an `['wait', 1500]` step
- no sliver of the part above or beside it shows at an edge. Set a smaller `pad` (`0` for none),
  or capture an element inside the part
- no button or outline shows that only focus brings out: focus stays where the last click left
  it. End with a click on something neutral, such as the screen's heading
- **nothing private is in it**

Be most careful with these screens. Crop them to what the article needs, or leave them out:
- **Settings › Users** and **Groups**, and anything that names people: page history, Site
  history, comments, the lock and "currently viewing" notices
- **Forms** (the submissions) and **Reports › Form submissions to review**
- **Settings › Site status**, the **Go-live checklist** and other screens for the developers
- **Any list** that shows people's names

The local copy's own user, Alex Morgan (`admin@example.com`), is made up and fine to show; it
appears in the sidebar's account menu, in history and in lock notices.

The kit marks Wagtail's own notices as seen (the badge on **Help**), and shows Wagtail's
default picture instead of Gravatar's; anything else may need an `actions` step.

## Where a shot differs from what readers see

Write the text around these differences, and check the alt text says only what the shot shows:
- **The site is live, as after launch** ([02](02-local-copy.md#the-site-is-live-as-after-launch)),
  even when the live site is still in staging: the client uses the admin after launch. So no
  shot shows the Staging banner. Give it one sentence where the guide describes the site's
  status, such as "Before launch, a **Staging** banner shows at the top of every admin screen; it
  disappears when the website goes live.", with no section and no screenshot of its own.
- **The tracking IDs are empty** in Settings › Tracking & consent (a live local website would
  otherwise count visits). To show the live site's IDs (ask the developer, or see the sample),
  type them in the shot, which never saves, and end with a click on something neutral, here
  the field's help text. Wagtail may then show "You have unsaved edits" beside **Save**: crop
  to the section (`panel: 'Tracking'`).
  ```js
  { name: 'site/admin-tracking', setting: 'site_settings.TrackingSettings', panel: 'Tracking',
    actions: [
      ['click', '#id_ga4_measurement_id'],
      ...[...'G-ABC123XYZ'].map((key) => ['press', key]),
      ['click', 'text=For example G-ABC123XYZ'],
    ] },
  ```
- **The Go-live checklist fails the checks for the server** (no deploy hook, no build
  tracking), which the live site passes. Crop it to what holds on the live site: its status
  line (`selector: '.headless-seo-status', grow: true`) and **Return to staging**
  (`selector: '.headless-seo-actions', grow: true`).
- **Animations are stopped.** Shots are taken the way the site looks to a visitor who asks for
  less motion. A moving part, such as a slideshow, shows still, and controls that exist only
  for the movement are missing. Describe the movement from the code.
- **Images are uncropped on the local website.** The copy turns image transformations off, so
  the website shows each image's file as it is, where the live site crops it around its focal
  point. Check a crop against the live site's public page before describing it.
- **Times are in the website's time zone** (UTC on starter sites, unless the site sets
  another), not the developer's.
- **Dates move on.** "2 hours ago", today's date, or a scheduled time change every time a shot
  is retaken. Keep records made in `sample/local-data.py` dated relative to today, and don't
  write text that depends on the dates in a shot.
- **The local copy's user is new.** Alex Morgan has edited nothing, has no profile picture and
  has never been sent anything ("Your most recent edits" is empty, for example). A reader
  always sees their own. Crop those parts out, or say in the article what the reader sees
  instead.
- **Nothing waits for a rebuild.** The local website isn't rebuilt when something is published
  (it shows the content as it was when it started; Preview shows later changes), and the copy
  has no deploy hook: Deployments says "No deployments yet." and the dashboard "The website has
  not been deployed from the CMS yet." Describe the statuses readers see from the starter's
  docs, crop those messages out, and show only what the local copy shows.

## In articles

```mdx
<Screen name="pages/admin-home-hero" alt="The Hero fields of the home page" />
<Screen name="start/panel-status" alt="The Status panel" width={320} />
```

Shots are taken at twice their displayed size. A name with no file shows a
"Screenshot to come" box, and `npm run check` fails until the shot is taken.
