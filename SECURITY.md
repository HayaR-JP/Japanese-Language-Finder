# Security

What protects School Finder, and the settings that live in the Cloudflare and GitHub dashboards rather than in code.

## What the code does

| Area | Protection |
| --- | --- |
| Security headers | `docs/_headers` sets a Content Security Policy (scripts, styles, fonts, map tiles and frames only from this site and the few services it uses), HSTS, `X-Frame-Options: DENY` (no embedding in other sites), `nosniff`, a referrer policy and a permissions policy. API responses set their own strict headers. |
| `/api/prepare` (Inquire button) | Accepts only `POST` with JSON from a page on this same site (Origin header required), at most 20 KB. Per-IP limits: 10 a minute (rate limit binding) and 20 an hour (D1). Site-wide cap of 1500 AI translations a day (`MAX_TRANSLATIONS_PER_DAY`); above it the page still works, without the Japanese translation. Optional Cloudflare Turnstile bot check. |
| `/api/inquiry` (old form) | Switched off (410) unless `INQUIRY_ENABLED` is `true`. It stores names and emails, so it stays off while the page doesn't use it. |
| Personal data | `inquiry_clicks` keeps no name, email or message. IP addresses are stored only as salted hashes and wiped after 2 days. |
| Rendering | School data, translations and messages are escaped before they go into the page; links from data must start with `http://` or `https://`. |
| Dependencies | Leaflet is vendored in `docs/vendor/`; the site loads no third-party JavaScript except Turnstile, and only when it's turned on. |

## Dashboard settings

### 1. Set the IP salt (do this first)
Without it, IP hashes use a default that is public in this repository, so they could be reversed.

1. Cloudflare dashboard > **Workers & Pages** > `www` > **Settings** > **Variables and Secrets** > **Add**.
2. Type **Secret**, name `IP_SALT`, value: a long random string (for example, 40 random letters and digits from a password manager).
3. **Deploy**.

### 2. Turn on Turnstile (free bot check)
1. Cloudflare dashboard > **Turnstile** (left sidebar, under Application security) > **Add widget**.
2. Widget name `School Finder`. Hostname: `www.schoolfinder.workers.dev` (add `localhost` too if you test locally). Widget mode **Managed**. **Create**.
3. Copy the **Site Key** and the **Secret Key**.
4. Workers & Pages > `www` > Settings > Variables and Secrets > **Add**: `TURNSTILE_SITE_KEY` as **Text** with the site key, and `TURNSTILE_SECRET` as **Secret** with the secret key. **Deploy**.
5. Open the site, click Inquire on a school: a small "Verify you are human" box appears above the button.

To turn it off again, delete `TURNSTILE_SECRET`.

### 3. Remove secrets that aren't used
The page no longer sends email through Resend.

1. Workers & Pages > `www` > Settings > Variables and Secrets: delete `RESEND_API_KEY`, `INQUIRY_TO` and `MAIL_FROM` (click the three dots next to each > **Delete**), then **Deploy**.
2. resend.com > **API Keys**: revoke the key you created for School Finder.

### 4. Delete the old worker
1. Workers & Pages > `japanese-language-finder` > check **Metrics** shows no recent traffic you care about.
2. **Settings** > scroll to the bottom > **Delete** > type the name to confirm.

### 5. Get warned about costs
Workers AI and Workers are free within daily allowances. On the paid Workers plan, use above the allowance is billed.

1. Cloudflare dashboard > **Manage account** > **Notifications** > **Add**.
2. Choose **Usage Based Billing** and set an alert for Workers AI (and Workers requests).

### 6. Protect the accounts
Anyone who gets into these accounts can change the live site, so these matter most.

- Cloudflare: profile icon > **Profile** > **Authentication** > turn on **Two-Factor Authentication**.
- GitHub: profile picture > **Settings** > **Password and authentication** > enable two-factor authentication.
- GitHub repository > **Settings** > **Rules** > **Rulesets** > **New branch ruleset**: target `main`, turn on **Restrict deletions**, **Block force pushes** and **Require a pull request before merging**. Every push to `main` goes live, so this stops accidental or malicious direct pushes.

### 7. WAF, Bot Fight Mode and rate limiting rules
These Cloudflare features work on a domain you add to Cloudflare, not on a `*.workers.dev` address. The code-level limits above cover the API until then. Once the site has its own domain (Workers & Pages > `www` > Settings > **Domains & Routes** > **Add** > Custom domain):

- **Security** > **Bots** > turn on **Bot Fight Mode**.
- **Security** > **WAF** > **Rate limiting rules** > **Create rule**: if URI Path starts with `/api/`, same IP, 20 requests per 10 seconds, action **Block** for 10 seconds.
- Then disable the `workers.dev` route (Settings > Domains & Routes) so traffic can't go around these rules.

## Known gaps

- The page's main script is inline in `docs/index.html`, so the Content Security Policy has to allow inline scripts. Moving it to its own file would let the policy drop `'unsafe-inline'` and block injected scripts outright.
- Pull request previews write to the production D1 database (see `wrangler.jsonc`).
- Google Fonts receives visitors' IP addresses. Self-hosting the fonts would remove that.
