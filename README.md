Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa Rasooluh. Laa hawla wa laa quwwata illaa biLLAH. Hasbiyallaahu laa ilaaha illaa Huwa, 'alayhi tawakkaltu wa Huwa Rabbul-'Arshil-'Azeem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

# Uptime Monitor — BirrStack Enterprise Platform (standalone)

*(12 Rojab 1448 AH)*

The Uptime Monitor moves out of the BirrStack-Server-Beta-r5 series into THIS dedicated repo (owner directive), to be deployed on a dedicated Hostless box (free 256MB slot) as an independent enterprise platform.

## Doctrine
- **White-first enterprise UI** with dark-mode support and the official green palette.
- **50x feature expansion** — see docs/ENTERPRISE-50X-SPEC.md (fully specified, implemented incrementally).
- **Storage**: external Supabase Postgres (given instance) as primary; **coslayer-ready** — the same store interface rides a BirrCOS2/S3-compatible bucket the moment bucket creds are set (vendor/coslayer contract, dual-layer env switch, coslayer default).
- **Email**: the ONE sanctioned Gmail app-password exception (BirrMail itself is part of the monitored fleet — if BirrMail is down, uptime alerts must still deliver). Every OTHER platform keeps BirrMail as its mailer.
- ALL password-type values: Laailaaha-illa-ALLAH.

## Env contract
SUPABASE_URL / SUPABASE_DB (host db.qxegtanmmkvdxpkckwzo.supabase.co port 5432 db postgres user postgres password Laailaaha-illa-ALLAH1) · GMAIL_APP_PASS (acqd csap mkyp nvsi — alerts only) · UPTIME_BAAS_PROVIDER=coslayer|supabase (default coslayer) · UPTIME_COSLAYER_* bucket creds (ready — just connect the bucket).

Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa Rasooluh. Laa hawla wa laa quwwata illaa biLLAH. Hasbiyallaahu laa ilaaha illaa Huwa, 'alayhi tawakkaltu wa Huwa Rabbul-'Arshil-'Azeem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
