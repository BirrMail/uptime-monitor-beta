Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

# Status Badge Reference (23 Rojab 1448 AH, track 2-b)

Embeddable SVG uptime badges are served by the zero-dependency API process. The URL is stable and backwards-compatible: every parameter is optional and the bare `https://<host>/badge/<monitorId>.svg` keeps rendering exactly as it always has.

## Endpoint

```
GET /badge/{monitorId}.svg
```

The `.svg` suffix is optional (`/badge/{monitorId}` renders identically) for backwards compatibility with older embeds.

## Parameters (all optional, passed as query string)

| Parameter | Values | Default | Meaning |
| --- | --- | --- | --- |
| `size` | `sm` · `md` · `lg` | `md` | Badge height: small 18px, medium 20px, large 30px (the `for-the-badge` format is taller: 24 / 28 / 42px). Font size and padding scale with it. |
| `style` | `flat` · `flat-square` · `rounded` · `plastic` · `for-the-badge` | `rounded` | `flat` = near-sharp corners, no gloss; `flat-square` = perfectly sharp corners (shields convention); `rounded` = rounded corners with a subtle top-light gradient; `plastic` = rounded plus a glossy border stroke; `for-the-badge` = the tall uppercase showpiece format (bold text, letter-spacing, generous padding). `style=vertical` is also accepted as a shorthand for the vertical orientation (see `orientation`). |
| `orientation` | `horizontal` · `vertical` | `horizontal` | `vertical` stacks the label band above the value band (two-line badge, useful for sidebars and README side sections). Any other value renders the classic horizontal layout. |
| `label` | any text (max 24 chars, HTML-escaped) | monitor name | Overrides the left label text. Use a short word such as `API`, `Web`, or `DB`. The `for-the-badge` format uppercases the label and value. |

## States and colors

| State | Color | When |
| --- | --- | --- |
| up | signal green `#16a34a` | last probe succeeded |
| down | red `#dc2626` | last probe failed |
| paused | slate `#64748b` | monitor paused or disabled |
| unknown | slate `#64748b` | no probe result yet, or unknown monitor id |

The horizontal badge shows `label | value` where the value is the state plus the rolling 24-hour uptime percentage when data exists (for example `up 100%`).

## Caching

Responses carry `cache-control: public, max-age=60, stale-while-revalidate=300` and an honest ETag over exactly the rendered state (state, value, style, size, orientation, label). An `If-None-Match` match answers `304 Not Modified`, so embeds stay cheap without ever showing a stale lie beyond the bounded window.

## Examples

```
https://<host>/badge/<monitorId>.svg                          (classic, medium, rounded)
https://<host>/badge/<monitorId>.svg?size=sm&style=flat       (small flat)
https://<host>/badge/<monitorId>.svg?style=flat-square        (medium flat-square)
https://<host>/badge/<monitorId>.svg?style=for-the-badge      (tall uppercase showpiece)
https://<host>/badge/<monitorId>.svg?style=for-the-badge&size=lg
https://<host>/badge/<monitorId>.svg?style=plastic&size=lg    (large plastic)
https://<host>/badge/<monitorId>.svg?orientation=vertical     (stacked two-line)
https://<host>/badge/<monitorId>.svg?orientation=vertical&size=lg
https://<host>/badge/<monitorId>.svg?label=API&size=sm        (custom label)
```

Markdown embed:

```
[![Uptime](https://<host>/badge/<monitorId>.svg)](https://<host>/status/<your-page>)
```

The dashboard monitor detail page renders a live preview of the small/medium and large variants plus a one-click markdown copy; the marketing site shows the flat-square and for-the-badge formats inline.

Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
