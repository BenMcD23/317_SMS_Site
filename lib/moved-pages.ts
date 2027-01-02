/**
 * Where pages used to live. A page's address starts with the sidebar section
 * it's under (/training/classifications, /squadron/attendance); these are the
 * addresses from before that, still in bookmarks, emails, notifications, the
 * installed app's shortcuts, the VP sync bookmarklet and people's pinned
 * pages. One list, so the redirects (next.config.ts) and the pins can't disagree.
 */

/** Old page → new. Everything under the old address moves with it. The first match wins. */
const MOVED_TREES: Array<[from: string, to: string]> = [
  ["/drill", "/training/drill"],
  ["/recruits", "/cadets/recruits"],
  ["/cadets/assessments", "/assessments/results"],
  ["/cadets/inspections", "/snco/inspection-scores"],
  ["/nco-dashboard", "/snco/nco-dashboard"],
  ["/discipline", "/snco/discipline"],
  ["/nco-appraisals", "/snco/appraisals"],
  ["/nco-notes", "/snco/staff-notes"],
  ["/check-in", "/nco-team/check-in"],
  ["/session-plans", "/nco-team/session-plans"],
  ["/nco-holidays", "/nco-team/holidays"],
  ["/nco-comments", "/nco-team/comments"],
  ["/attendance/reports", "/nco-team/parade-reports"],
  // Per-NCO attendance moved into the NCO dashboard; has to be ahead of /attendance.
  ["/attendance/ncos", "/snco/nco-dashboard"],
  ["/attendance", "/squadron/attendance"],
  ["/texts/messages", "/comms/texts"],
  ["/texts/recipients", "/comms/text-recipients"],
  ["/tools/programme-updater", "/comms/programme-from-drive"],
  ["/tools/newsletter-updater", "/comms/newsletter"],
  ["/tools/gallery-updater", "/comms/gallery"],
  ["/tools/website-people", "/comms/website-people"],
  ["/tools/ji-ao-generator", "/squadron/ji-ao-generator"],
  ["/tools/docs-assistant", "/squadron/docs-assistant"],
  ["/tools/scraper", "/data/scrapers"],
  ["/applications", "/squadron/applications"],
  ["/committee/requests", "/squadron/committee-requests"],
  ["/form-generators", "/squadron/travel-claims"],
  ["/backups", "/data/backups"],
  ["/usage", "/data/usage"],
  ["/staff/overview", "/oc/staff"],
  ["/staff", "/oc/staff"],
  ["/cadets/leaving", "/oc/leaving"],
  ["/cadets/classification-day", "/training/plan"],
  ["/cadets/theory", "/training/progress"],
];

/** The old Classifications page kept its tab in ?tab=; each tab is a Training page now. */
const CLASSIFICATION_TABS = [
  ["progress", "/training/progress"],
  ["record", "/training/progress"],
  ["qr", "/training/qr-codes"],
] as const;

/**
 * For next.config.ts. The tabbed Classifications redirects come before the
 * plain one, as the first match wins. Next keeps the old query string, and
 * ?tab= on a Training page is ignored, so that's harmless.
 */
export const PAGE_REDIRECTS = [
  ...CLASSIFICATION_TABS.map(([tab, destination]) => ({
    source: "/cadets/classifications",
    has: [{ type: "query" as const, key: "tab", value: tab }],
    destination,
    permanent: false,
  })),
  { source: "/cadets/classifications", destination: "/training/classifications", permanent: false },
  // The section's own address, which used to be the classification board.
  { source: "/training", destination: "/training/classifications", permanent: false },
  ...MOVED_TREES.flatMap(([from, to]) => [
    { source: from, destination: to, permanent: false },
    { source: `${from}/:path+`, destination: `${to}/:path+`, permanent: false },
  ]),
];

/** A page's address today, given one that may be from before it moved. */
export function movedPath(path: string): string {
  if (path === "/training") return "/training/classifications";
  for (const [from, to] of MOVED_TREES) {
    if (path === from || path.startsWith(from + "/")) return to + path.slice(from.length);
  }
  return path;
}
