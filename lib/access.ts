/** Which routes each role may reach. Single source of truth for both the
 *  middleware gate (auth.config.ts) and the sidebar (components/app-shell.tsx),
 *  so a link is only ever shown if navigating to it would actually work. */

const NCO_ALLOWED_ROUTES = [
  "/",
  "/stats",
  // Results and the marking sheets.
  "/assessments",
  // Classifications, lesson plan, theory progress, QR codes and drill. Drill
  // sign-off is still staff and SNCOs only; the API keeps that.
  "/training",
  // The month's programme: NCOs read it and comment; the API keeps changes to staff.
  "/programme",
  // Tonight's door: NCOs tick in cadets without their phone.
  "/nco-team/check-in",
  "/nco-team/session-plans",
  "/nco-team/holidays",
  "/nco-team/comments",
  // Parade-night attendance reports. The page is open to every SNCO and NCO,
  // but the API only answers those staff have put on the recipient list.
  "/nco-team/parade-reports",
  "/settings",
];
// Who gets the reports is staff's call.
const PARADE_REPORT_SETTINGS = "/nco-team/parade-reports/settings";
const INSPECTION_ROUTE = "/assessments/inspection";
const MOI_ROUTE = "/assessments/moi";

function under(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(route + "/");
}

// staff see everything; SNCOs get the NCO routes plus inspections; NCOs get the
// NCO routes minus inspections. The MOI sheet is staff only.
export function canAccess(role: string | undefined, pathname: string): boolean {
  if (role === "staff") return true;
  if (under(pathname, MOI_ROUTE)) return false;
  if (under(pathname, PARADE_REPORT_SETTINGS)) return false;
  if (under(pathname, INSPECTION_ROUTE)) return role === "snco";
  return NCO_ALLOWED_ROUTES.some((route) => under(pathname, route));
}

/** Pages only the owner may open: backups and usage analytics. The API enforces it too. */
const OWNER_ROUTES = ["/data/backups", "/data/usage"];

/**
 * Whether the page is the owner's alone. Checked in the middleware next to
 * `canAccess`, so another staff member is sent to /unauthorized like any other
 * page they can't open, instead of loading the page to find it says no.
 */
export function isOwnerOnly(pathname: string): boolean {
  return OWNER_ROUTES.some((route) => under(pathname, route));
}
