# API tests (Postman + Newman)

`lead-generation-tool.postman_collection.json` holds regression tests for every `/api/*` route. Import it and `local.postman_environment.json` into Postman to run requests by hand, or run the whole suite from the command line:

```bash
npm run test:api            # regression suite, also run by GitHub Actions
npm run test:api:defects    # known defects, expected to fail until fixed
```

The runner starts throwaway servers on ports 3100 to 3102 with `APIFY_TOKEN` blank, so no paid Apify run can start. It backs up and restores any saved results file you have locally. JUnit reports go to `postman/results/`.

| Folder | What it checks |
|---|---|
| Health and config | Health check, data sources, web app, unknown routes |
| Lead search validation | `leadCount` boundaries and types, location and topic rules, form-encoded bodies |
| Saved results | 404 before any run; filtering, CSV headers, escaping and file name with a seeded fixture |
| Rate limiting | 3 requests allowed, the 4th gets 429 with `Retry-After` |
| Known defects | DEF-13 to DEF-15, see the [defect log](https://github.com/Pjekpo/Coach4Improvement/blob/main/docs/DEFECTS.md) |
