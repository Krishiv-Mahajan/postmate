/**
 * The fixed slot for the worked example on /api/demo/example.
 *
 * It lives here, not in the route file, because a Next.js route module may only
 * export its route handlers and its own config fields - any other export fails
 * the production type check. The value is fixed so the example is created once
 * per database rather than once per click.
 */
export const EXAMPLE_SLOT = "2026-12-20T15:30:00.000Z";
