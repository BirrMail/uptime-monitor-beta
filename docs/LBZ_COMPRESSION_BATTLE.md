Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

# LBZ v1 — Real Compression Chain + Metered Mode Battle Report

Date: 22 Rojab 1448 AH
Scope: `vendor/coslayer/coslayer.mjs` vendored copy 1.6.0 → 1.7.2 (LBZ compression fix) with metered mode retained.

## Root cause (as directed, verified)

The LBZ v1 writer used transform id **0 = identity**: raw table JSON was wrapped with the
`LBZ\x01` magic + header but never compressed, so any text editor could open a `.lbz`
file and read its full contents. The decoder accepted only `tid === 0` and threw
`unsupported LBZ transform` for anything else, making multilayer compression impossible.

## The fix (security layers, NO encryption — as directed)

- Transform chain (container layout UNCHANGED, decoder is a superset):
  - `tid 0` = identity (legacy passthrough — all pre-fix containers stay readable)
  - `tid 1` = DEFLATE raw, level 9 (`node:zlib deflateRawSync`)
  - `tid 2` = GZIP, level 9 (`node:zlib gzipSync`)
- Descriptors are written in application order; decode walks them forward and undoes
  every transform in REVERSE order, verifying `orig_len` + `orig_crc` of the ORIGINAL bytes.
- Env: `LBZ_LAYERS` (default 1; 0 = legacy identity; capped 4), `LBZ_ALGO` (`deflate` default | `gzip`).
- `node:zlib` loads via a guarded top-level await (Node-only; other runtimes fall back to the identity chain).
- Metered mode (21 Rojab 1448 AH) is fully retained: env `COSLAYER_METERED` default OFF.

## Battle results — 15/15 PASS (scripts/lbz_battle.mjs harness, local S3 fixture)

| # | Check | Result |
|---|-------|--------|
| 1 | Default write: 300 docs persisted | PASS |
| 2 | Container exists with `LBZ\x01` magic | PASS |
| 3 | NOT text-editor readable (zero JSON leak, binary container) | PASS |
| 4 | Deflate chain decodes to full table JSON (orig_len verified) | PASS |
| 5 | Compression actually shrinks: 117,319 B → 9,490 B (**12.4x**) | PASS |
| 6 | Deflate file decoded by a gzip-configured reader (cross-algo) | PASS |
| 7 | Gzip 2-layer container carries n=2 transforms | PASS |
| 8 | Double-gzip chain round-trips to the exact JSON | PASS |
| 9 | Legacy identity container (pre-fix format) still decodes | PASS |
| 10 | Corrupted container rejected (integrity failure, never silently loads) | PASS |
| 11 | Container integrity detectable at byte level | PASS |
| 12 | Metered read-your-write: 40 concurrent inserts, immediate query = 40 | PASS |
| 13 | Metered batching: 40 inserts collapsed into **1 PUT** | PASS |
| 14 | Normal mode read-your-write: immediate = 40 | PASS |
| 15 | Normal mode per-op persistence: 40 PUTs (one per op) | PASS |

## Deployment posture

- `LBZ_LAYERS` defaults to 1 (real compression on, zero config) — `LBZ_LAYERS=0` reverts to the legacy identity writer if ever needed.
- Old identity containers remain fully readable forever; no data migration required.
- Metered mode stays OFF by default (production buckets without CRUD cycle limits, as directed).

Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
