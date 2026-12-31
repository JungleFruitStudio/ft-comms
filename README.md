# FT Comms

Foreign Tongues' people registry, with segments, email and (soon) texts in one place. Internal use only.
Lives at https://ft-comms.vercel.app. Pairs with Foreign Tongues Social, FT Events and FT Stopmotion: the same
sign-in, the same look.

- **Sign-in**: FTS's accounts (the same Supabase project). Who may come in is one database function,
  `ftc_allowed()` (today: every active FTS member). Only FTS admins can send marketing email or change Settings.
- **Database**: the `ftc_*` tables in Foreign Tongues' own Supabase project (`ctmvkumkqlspyenbnnkn`; from Claude,
  use the "FT Supabase" connector, never the Jungle Fruit one). Set up by the migration `ft_comms_setup`.
  - `ftc_people` (names, `emails[]`, `phones[]`, `tags[]`, marketing consent, `last_contact_at`, `follow_up`: the day to get back to them, which puts them on Home that week; `introduced_by_id` links the person who introduced them, or `introduced_by` keeps a name typed in for someone not in the registry), `ftc_orgs` (name, kind, website, Instagram, email, phone, city, address, notes, and who introduced them, as on people),
    `ftc_timeline` (everything that happened with a person: notes, emails, texts, calls, meetings, orders; an order's full detail is in `meta`; a note, call, meeting or text written in the formatting editor keeps cleaned-up HTML in `body` and has `meta.rich`, see `js/rich.js`), `ftc_segments` (saved
    filters; `rules` is read by `js/model.js` `matches`), `ftc_emails` (drafts and sent), `ftc_settings` (sender),
    `ftc_private` (the unsubscribe secret; nobody can read it through the API).
  - `ftc_people.ext` keeps what came with a person from another system as it was exported (`ext.squarespace`).
  - Phone numbers are stored as `+` and digits (ten digits are taken as US), emails lowercased.
  - The hourly FT backup takes these tables too (`ftb_tables()` matches `ftc_`).
- **Composer**: an email is a list of blocks (`ftc_emails.blocks`: heading, text, image, button, product, line, space)
  plus a subject and preview text. `js/render.mjs` is the one Foreign Tongues layout, used by the preview in the browser
  and by every send on the server (`api/_mail.js`), with a plain-text copy. Images go to the public storage bucket
  `ftc` (made smaller first). Products come from the storefront's public product list (`api/products.js`), so no
  Shopify permission is needed. Templates are emails with `is_template`; automatic emails have `kind = 'auto'` and an
  `auto_key` (today: `mending_nights_confirmation`, sent by `api/signup-mail.js`). Scheduled emails have
  `status = 'scheduled'` and `send_at`; the list is fixed when scheduling, and the database timer `ftc-send-due` asks
  `api/send-due.js` every 5 minutes when one is due (`ftc_due_emails` hands it over and marks it sending; marketing only
  if an admin scheduled it).
- **Email**: sent through Resend by `api/send.js` (env `RESEND_API_KEY` on this Vercel project; the from address
  must be on a domain verified in Resend). Marketing goes only to people with `email_ok` who haven't unsubscribed,
  carries an unsubscribe link (`api/unsub.js`, signed in the database by `ftc_sig`) and the postal address from
  Settings. Direct is a personal note to 25 people at most. Each send writes an `email_out` entry per person; a
  retry skips people who already have one for that email.
- **FT Events**: every guest and team member of an event is a person here, with the event on their timeline
  (`ftc_sync_event`, run by a trigger on `fte_events`; links in `ftc_event_links`, read through the view
  `ftc_event_people`). People are matched by email, then phone, then name; nothing in FT Events is changed. A segment
  can pick an event's guests or team (`rules.event`), and Email offers them directly under "To".
- **Automatic tags**: `repeat customer` (two or more orders, from Wix, Squarespace or Shopify; cancelled, voided and fully
  refunded ones don't count) and `repeat event guest` (on the guest list of two or more events; cancellations, no-shows and
  team don't count, a booking for a coming event does). `ftc_auto_tags` works them out from the timeline; triggers on
  `ftc_timeline` and on `ftc_people.tags` keep them right, so they can't be added or removed by hand (`AUTO_TAGS` in
  `js/model.js`). Segments can use them like any tag.
- **Old stores' orders**: 8 from Wix (June to August 2025) and 13 from Squarespace, imported once from their exports
  (`meta.store`, `meta.order_id`). The unique index `ftc_timeline_order_once` refuses the same store's order twice.
- **Shopify**: customers and orders flow in every 15 minutes (`api/shopify.js`, started by the database timer
  `ftc-shopify`; `ftc_shopify_ingest` matches people by Shopify id, then email, then phone). Shopify stays the source
  of truth for orders; FT Comms for people. The only thing written to Shopify is an unsubscribe. Env:
  `FT_SHOPIFY_CLIENT_ID`, `FT_SHOPIFY_CLIENT_SECRET` (shared variables in Vercel, linked to this project), `FT_SHOPIFY_SHOP` (optional).
- **Short links for FT Events**: `api/links.js` makes and updates redirects on foreigntongues.com (`/knits/sms2` to the
  tagged long link) for the Share links card in FT Events, with this app's Shopify sign-in. Needs the scopes
  `read_online_store_navigation` and `write_online_store_navigation`. It never touches a path the event didn't make.
- **Two people at once**: people, organizations and timeline entries come in live (`listen` in `js/db.js`; `ftc_orgs`
  is in the realtime publication too). Open pages follow other people's saves except in the field being typed in, and
  ask before replacing a field someone else changed meanwhile (`js/live.js`). Tags, emails and phones are changed by
  adding and removing single items (`ftc_person_list`), never by writing the whole list.
- **Mending Nights guest list**: the form on foreigntongues.com/pages/mending-nights calls the database's
  `ftc_signup` directly (publishable key; `api/signup.js` does the same for browsers without JavaScript). Each sign-up is
  a person with the tags `mending nights guest list`, `website signup`, `mend: <theme>` per box ticked and
  `via: <utm_source>`, marketing consent on, and the details in `ext.mending_nights`. The database then asks
  `api/signup-mail.js` (cron secret) to send the confirmation, at most one a day per person; its words can be changed in
  Settings' table under the key `mending_nights` ({subject, body}). The thank-you page's two questions go to
  `ftc_signup_answers` with the token from the sign-up (`night: tue` tags, `ext.mending_nights.neighborhood`).
  The Mending Nights page (`js/mending.js`) adds it all up: counts per theme, weeknight, source and neighborhood; click a
  bar to narrow the guest list, and save that as a segment. Tick people in the guest list to take them off it (removes the
  guest-list tags and `ext.mending_nights`; the person stays) or to delete them outright, e.g. test sign-ups. While `ftc_settings.mending_nights.test_inbox` is set, every
  confirmation goes to that address instead (development only).
- **History**: every insert, change and delete in the `ftc_*` tables goes into `ftc_history` (trigger `ftc_history_log`):
  who (`actor`, from the signed-in FTS person), or what made it (`via`: the database function, e.g. `ftc_signup`,
  `ftc_shopify_ingest`, `fte_events`), the row's name (`label`) and, for a change, `{field: [old, new]}` (`updated_at` and
  `last_contact_at` are left out; additions and deletions keep the whole row). It can't be changed or deleted by anyone
  (a trigger refuses). The History page (`js/history.js`) reads it.
- **Backup**: every night at midnight New York time, `api/backup.js` saves everything in `ftc_*` (not `ftc_private`) as
  one gzipped JSON file to FT Comms' own Cloudflare R2 bucket, `ft-comms/<year>/<date>_<time>.json.gz`, always a new file.
  The timer `ftc-backup` calls it at 04:00 and 05:00 UTC and the one that lands on midnight runs. The data comes from
  `ftc_backup_dump`; the result goes to `ftc_settings.backup` and shows in Settings, where an admin can back up now.
  Env: `R2_BACKUP_ACCOUNT_ID`, `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY`, `R2_BACKUP_BUCKET`. This is on top
  of the hourly FT backup (which goes to Studio's bucket).
- **Texts**: not connected yet. The plan is a small helper on one Mac that copies conversations with people in the
  registry into `ftc_timeline` (`text_in` / `text_out`), matched by phone number. Until then texts are logged by hand.
- **Code**: plain JavaScript modules, no build step. `js/app.js` (sign-in, pages), `js/home.js` (Home: follow-ups due this week), `js/db.js` (database),
  `js/model.js` (rules with no page in them), `js/people.js`, `js/pages.js`, `js/email.js`, `js/importer.js`.
  Bump `js/build.js` with every release.
