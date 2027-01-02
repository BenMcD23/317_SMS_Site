import type { LucideIcon } from "lucide-react";
import {
  ScanBarcode,
  Award,
  BadgeCheck,
  Bot,
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarOff,
  CalendarRange,
  ChartColumn,
  ChartColumnIncreasing,
  ChartLine,
  ChartNoAxesColumn,
  ClipboardCheck,
  ClipboardList,
  BookOpenCheck,
  ListChecks,
  QrCode,
  Contact,
  DatabaseBackup,
  DatabaseZap,
  FileCheck,
  FileSearch,
  FileText,
  Footprints,
  Gavel,
  GraduationCap,
  LayoutDashboard,
  LayoutGrid,
  MessageSquare,
  MessageSquareText,
  NotebookPen,
  Images,
  SquareUser,
  Newspaper,
  Orbit,
  Network,
  Package,
  Plane,
  Radio,
  ReceiptText,
  Shirt,
  ScanLine,
  ShieldCheck,
  BookUser,
  ShieldUser,
  ShoppingCart,
  Star,
  UserCheck,
  UserCog,
  UserMinus,
  UserPlus,
  UserRoundPlus,
  Users,
  UsersRound,
} from "lucide-react";

import { canAccess } from "@/lib/access";
import { OWNER_EMAIL } from "@/lib/config";

/**
 * The site map: what the sidebar shows, what the header breadcrumbs say, and
 * what the ⌘K palette searches. One definition so those three never disagree.
 *
 * Role gating is not repeated here. A link is shown when `canAccess` (the same
 * rule the middleware enforces) says the role can reach it, so nothing is ever
 * listed that would bounce to /unauthorized. `ownerOnly` / `ocOnly` are the two
 * cosmetic gates for pages whose real enforcement is on the API.
 */

export type NavLink = {
  kind?: "link";
  label: string;
  href: string;
  icon: LucideIcon;
  ownerOnly?: boolean;
  ocOnly?: boolean;
  /** Extra words the palette should match, e.g. old names people still use. */
  keywords?: string[];
  /** Highlight only on this exact path — for a group's landing page (/oc)
   *  whose siblings (/oc/leaving) live underneath it. */
  exact?: boolean;
  /** Left out of staff's menu: a cadet's own way in to something staff reach
   *  from elsewhere (NCOs book holidays here; staff see them on the NCO dashboard). */
  hideForStaff?: boolean;
};

/** A collapsible parent with its own children (Stores › Uniform › Stock). */
export type NavGroup = {
  kind: "group";
  label: string;
  icon: LucideIcon;
  links: NavLink[];
};

export type NavItem = NavLink | NavGroup;

export type NavSection = {
  label?: string;
  ownerOnly?: boolean;
  ocOnly?: boolean;
  items: NavItem[];
};

export const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { label: "Dashboard", href: "/", icon: LayoutDashboard },
      // Staff build it; NCOs read it and comment (lib/access.ts).
      {
        label: "Programme",
        href: "/programme",
        icon: CalendarRange,
        keywords: [
          "programme builder",
          "monthly programme",
          "parade nights",
          "sessions",
          "rooms",
          "rota",
          "who's teaching",
          "comments",
        ],
      },
      {
        label: "Squadron Stats",
        href: "/stats",
        icon: ChartLine,
        keywords: ["badge progression", "trends", "strength", "expiring"],
      },
      // Staff-only: lib/access.ts doesn't list it for NCOs, and the API requires staff.
      {
        label: "Assistant",
        href: "/assistant",
        icon: Bot,
        keywords: ["ai", "ask", "chat", "question", "who", "find"],
      },
      {
        kind: "group",
        label: "OC",
        icon: ShieldUser,
        links: [
          {
            label: "Dashboard",
            href: "/oc",
            icon: ShieldUser,
            ocOnly: true,
            exact: true,
            keywords: ["oc dashboard"],
          },
          {
            label: "Custom Dashboard",
            href: "/oc/custom",
            icon: LayoutGrid,
            ocOnly: true,
            keywords: ["grafana", "panels", "query", "charts", "build your own"],
          },
          {
            // Shorter than the page's own title, which the sidebar cuts off.
            label: "NCO Org Chart",
            href: "/oc/nco-chart",
            icon: Network,
            ocOnly: true,
            keywords: ["organisation chart", "structure", "flights", "corporal", "sergeant", "photos"],
          },
          {
            label: "Leaving Process",
            href: "/oc/leaving",
            icon: UserMinus,
            ocOnly: true,
            keywords: ["leavers", "lapsed cadets", "parent emails"],
          },
          {
            label: "Staff",
            href: "/oc/staff",
            icon: UserCog,
            ocOnly: true,
            keywords: ["cfav", "adults"],
          },
        ],
      },
    ],
  },
  {
    label: "Cadets",
    items: [
      { label: "Overview", href: "/cadets/overview", icon: Users, keywords: ["cadet list", "roll"] },
      // Staff-only (see lib/access.ts): parents' and medical details.
      {
        label: "Recruits",
        href: "/cadets/recruits",
        icon: UserPlus,
        keywords: ["joining form", "new cadets", "3822a", "3822h", "consent", "health declaration", "enrol"],
      },
      { label: "Events", href: "/cadets/events", icon: Calendar },
      // Staff-only (see lib/access.ts).
      {
        label: "DofE Activity Logs",
        href: "/cadets/activity-logs",
        icon: NotebookPen,
        keywords: ["dofe", "duke of edinburgh", "volunteering", "skills", "physical", "weekly log"],
      },
      {
        label: "Flying Paperwork",
        href: "/cadets/flying",
        icon: Plane,
        keywords: ["aef", "gliding", "tg21", "tg23", "av med"],
      },
      {
        label: "Audit",
        href: "/cadets/audit",
        icon: ShieldCheck,
        keywords: ["qualifications", "medical", "dietary", "wht", "weapon handling", "l98a2", "scorpion"],
      },
      // Staff-only (see lib/access.ts): every parent's phone and email.
      {
        label: "Contact Audit",
        href: "/cadets/contact-audit",
        icon: BookUser,
        keywords: ["parents", "next of kin", "phone numbers", "emails", "contact details", "guardian"],
      },
    ],
  },
  // One link per Training page; the board pages' own tabs move between them on a phone.
  {
    label: "Training",
    items: [
      {
        label: "Classifications",
        href: "/training/classifications",
        icon: GraduationCap,
        keywords: ["classification board", "exams", "resits", "leading", "senior", "master", "lessons"],
      },
      {
        label: "Lesson Plan",
        href: "/training/plan",
        icon: ListChecks,
        keywords: ["classification day", "tonight's lessons", "who's on which lesson"],
      },
      {
        label: "Theory Progress",
        href: "/training/progress",
        icon: BookOpenCheck,
        keywords: ["theory", "badges"],
      },
      { label: "QR Codes", href: "/training/qr-codes", icon: QrCode, keywords: ["lesson qr", "check in"] },
      // Every NCO can see it (lib/access.ts); staff and cadet SNCOs sign off.
      {
        label: "Drill",
        href: "/training/drill",
        icon: Footprints,
        keywords: ["drill syllabus", "5x5", "drill test", "marching", "squad drill", "progressive drill"],
      },
    ],
  },
  {
    label: "Assessments",
    items: [
      {
        label: "Results",
        href: "/assessments/results",
        icon: ClipboardCheck,
        keywords: ["assessments", "results"],
      },
      { label: "Inspection", href: "/assessments/inspection", icon: Shirt },
      { label: "Leadership", href: "/assessments/leadership", icon: Star },
      { label: "Radio", href: "/assessments/radio", icon: Radio },
      { label: "Space", href: "/assessments/space", icon: Orbit, keywords: ["blue space", "workbook"] },
      { label: "MOI", href: "/assessments/moi", icon: BookOpen, keywords: ["method of instruction"] },
    ],
  },
  // The adult SNCOs' tools: they sign in as staff, so all of it is staff-only
  // (lib/access.ts). Cadet SNCOs are a different thing.
  {
    label: "SNCO",
    items: [
      {
        label: "NCO Dashboard",
        href: "/snco/nco-dashboard",
        icon: UsersRound,
        keywords: ["nco attendance", "per nco", "nco holidays", "leave", "who's off", "nco team"],
      },
      {
        label: "Discipline Log",
        href: "/snco/discipline",
        icon: Gavel,
        keywords: ["discipline", "behaviour", "incident", "warning", "conduct", "sanction"],
      },
      {
        label: "Inspection Scores",
        href: "/snco/inspection-scores",
        icon: ChartColumnIncreasing,
        keywords: ["inspection history", "inspection dashboard", "inspections", "turnout scores"],
      },
      // The NCO gets their copy by email.
      { label: "Appraisals", href: "/snco/appraisals", icon: UserCheck, keywords: ["nco appraisals"] },
      // Staff's own notes about the NCOs, which the appraisals draw on.
      {
        label: "Staff Notes",
        href: "/snco/staff-notes",
        icon: MessageSquareText,
        keywords: ["nco notes", "observations", "voice note", "appraisal notes"],
      },
    ],
  },
  {
    label: "NCO Team",
    items: [
      {
        label: "Check-in",
        href: "/nco-team/check-in",
        icon: ScanLine,
        keywords: ["door", "tonight", "who's in", "qr code", "nfc", "register", "head count"],
      },
      { label: "Session Plans", href: "/nco-team/session-plans", icon: ClipboardList },
      // Staff see holidays on the NCO dashboard instead.
      {
        label: "Holidays",
        href: "/nco-team/holidays",
        icon: CalendarOff,
        keywords: ["nco holidays", "leave"],
        hideForStaff: true,
      },
      {
        label: "Comments",
        href: "/nco-team/comments",
        icon: MessageSquare,
        keywords: ["nco comments", "notes"],
      },
      // SNCOs and NCOs see the link; the API decides whether they're on the list.
      {
        label: "Parade Reports",
        href: "/nco-team/parade-reports",
        icon: CalendarCheck,
        keywords: ["attendance report", "absent", "register", "who was missing", "parade night"],
      },
    ],
  },
  {
    label: "Stores",
    items: [
      {
        kind: "group",
        label: "Uniform",
        icon: Package,
        links: [
          {
            label: "Stock",
            href: "/stores/uniform/stock",
            icon: Package,
            keywords: ["uniform stock", "shelves", "boxes"],
          },
          {
            label: "Orders",
            href: "/stores/uniform/orders",
            icon: ShoppingCart,
            keywords: ["uniform orders", "kitting"],
          },
          {
            label: "Book in",
            href: "/stores/uniform/book-in",
            icon: ScanBarcode,
            keywords: ["scan", "barcode", "stock number", "nsn", "delivery", "receive", "label"],
          },
          {
            label: "Insights",
            href: "/stores/uniform/insights",
            icon: ChartColumn,
            keywords: ["popular sizes", "what to order", "low stock", "unused stock", "reorder"],
          },
        ],
      },
      {
        kind: "group",
        label: "Badges",
        icon: Award,
        links: [
          {
            label: "Stock",
            href: "/stores/badges/stock",
            icon: Award,
            keywords: ["badge stock", "badge grid"],
          },
          { label: "Orders", href: "/stores/badges/orders", icon: ShoppingCart, keywords: ["badge orders"] },
        ],
      },
      {
        label: "Catalogue",
        href: "/stores/catalogue",
        icon: ListChecks,
        keywords: [
          "sizes",
          "item types",
          "add item",
          "new badge",
          "badge categories",
          "low stock level",
          "retire",
        ],
      },
    ],
  },
  {
    label: "Comms",
    items: [
      {
        label: "Parade Night Texts",
        href: "/comms/texts",
        icon: MessageSquareText,
        keywords: ["sms", "messages"],
      },
      {
        label: "Text Recipients",
        href: "/comms/text-recipients",
        icon: Contact,
        keywords: ["phone numbers"],
      },
      {
        label: "Programme from Drive",
        href: "/comms/programme-from-drive",
        icon: Calendar,
        keywords: ["website", "publish", "google doc"],
      },
      { label: "Newsletter", href: "/comms/newsletter", icon: Newspaper, keywords: ["website"] },
      { label: "Gallery", href: "/comms/gallery", icon: Images, keywords: ["website", "photos"] },
      {
        label: "Staff & NCO Photos",
        href: "/comms/website-people",
        icon: SquareUser,
        keywords: ["website", "photos", "our staff", "our ncos", "promotion"],
      },
    ],
  },
  {
    label: "Squadron",
    items: [
      // Staff-only (see lib/access.ts), as the API requires.
      {
        kind: "group",
        label: "Applications",
        icon: FileCheck,
        links: [
          {
            label: "Staff Cadets",
            href: "/squadron/applications/staff-cadets",
            icon: BadgeCheck,
            keywords: [
              "staff cadet application",
              "pi501",
              "18th birthday",
              "bpss",
              "dbs",
              "5-01",
              "turning 18",
            ],
          },
          {
            label: "Adult Staff",
            href: "/squadron/applications/adult-staff",
            icon: UserRoundPlus,
            keywords: [
              "uniformed staff",
              "cfav application",
              "snco",
              "cfc",
              "officer",
              "wing board",
              "1-10",
              "cic",
            ],
          },
        ],
      },
      {
        label: "Attendance",
        href: "/squadron/attendance",
        icon: CalendarCheck,
        keywords: ["parade nights", "turnout"],
      },
      {
        label: "Committee Requests",
        href: "/squadron/committee-requests",
        icon: ReceiptText,
        keywords: ["purchase", "civcom"],
      },
      {
        label: "JI / AO Generator",
        href: "/squadron/ji-ao-generator",
        icon: FileText,
        keywords: ["joining instructions", "admin order"],
      },
      // Staff-only: lib/access.ts doesn't list it for NCOs, and the API requires staff.
      {
        label: "Docs Assistant",
        href: "/squadron/docs-assistant",
        icon: FileSearch,
        keywords: ["ai", "chatbot", "rafac documents", "policy", "acp", "jsp", "sharepoint"],
      },
      {
        kind: "group",
        label: "Travel Claims",
        icon: ReceiptText,
        links: [
          {
            label: "F1771e",
            href: "/squadron/travel-claims/f1771e",
            icon: ReceiptText,
            keywords: ["travel claim", "expenses"],
          },
          {
            label: "HTD",
            href: "/squadron/travel-claims/htd",
            icon: ReceiptText,
            keywords: ["home to duty", "7101"],
          },
        ],
      },
    ],
  },
  {
    label: "Data",
    items: [
      { label: "Bader Scrapers", href: "/data/scrapers", icon: DatabaseZap, keywords: ["sync", "import"] },
      { label: "Backups", href: "/data/backups", icon: DatabaseBackup, ownerOnly: true },
      {
        label: "Usage",
        href: "/data/usage",
        icon: ChartNoAxesColumn,
        ownerOnly: true,
        keywords: ["analytics", "stats"],
      },
    ],
  },
];

/**
 * The bottom tab bar on a phone: plain links, one tap each, in a strip that
 * scrolls sideways when they don't fit. "More" (pinned at the end) opens the
 * full sidebar for the rest. `match` widens what lights a tab (a cadet's record
 * lights "Cadets"); the longest match wins.
 *
 * Order is by use. Staff's comes from prod's Usage_Daily (Oct-Nov 2026,
 * distinct staff-days on each page's own API calls): Cadets, Stats, uniform
 * and badge stock, Committee, orders, Scrapers, Training, Attendance, Marking.
 * Check-in is new (no data yet) but is the door on parade night, so it sits
 * up front. NCOs and SNCOs had no SMS-site usage at all (only the cadet
 * portal), so theirs is every page they can reach, in parade-night order.
 */
export type MobileTab = { label: string; href: string; icon: LucideIcon; match: string[] };

const HOME: MobileTab = { label: "Home", href: "/", icon: LayoutDashboard, match: [] };
const CHECK_IN: MobileTab = { label: "Check-in", href: "/nco-team/check-in", icon: ScanLine, match: [] };
const STATS: MobileTab = { label: "Stats", href: "/stats", icon: ChartLine, match: [] };

// Shared by SNCOs and NCOs; canAccess drops Inspect for NCOs.
const NCO_TEAM: MobileTab[] = [
  HOME,
  CHECK_IN,
  { label: "Plans", href: "/nco-team/session-plans", icon: ClipboardList, match: [] },
  { label: "Inspect", href: "/assessments/inspection", icon: Shirt, match: [] },
  { label: "Leadership", href: "/assessments/leadership", icon: Star, match: [] },
  { label: "Radio", href: "/assessments/radio", icon: Radio, match: [] },
  { label: "Space", href: "/assessments/space", icon: Orbit, match: [] },
  { label: "Results", href: "/assessments/results", icon: Award, match: [] },
  STATS,
  // Read and commented on at home, not on parade night, so after the night's pages.
  { label: "Programme", href: "/programme", icon: CalendarRange, match: [] },
  { label: "Holidays", href: "/nco-team/holidays", icon: CalendarOff, match: [] },
  { label: "Comments", href: "/nco-team/comments", icon: MessageSquare, match: [] },
  { label: "Training", href: "/training/classifications", icon: GraduationCap, match: ["/training"] },
  { label: "Drill", href: "/training/drill", icon: Footprints, match: [] },
];

const MOBILE_TABS: Record<"staff" | "snco" | "nco", MobileTab[]> = {
  staff: [
    HOME,
    { label: "Cadets", href: "/cadets/overview", icon: Users, match: ["/cadets"] },
    CHECK_IN,
    { label: "Stock", href: "/stores/uniform/stock", icon: Package, match: ["/stores"] },
    { label: "Orders", href: "/stores/uniform/orders", icon: ShoppingCart, match: ["/stores/badges/orders"] },
    { label: "Badges", href: "/stores/badges/stock", icon: Award, match: [] },
    STATS,
    { label: "Committee", href: "/squadron/committee-requests", icon: ReceiptText, match: [] },
    { label: "Scrapers", href: "/data/scrapers", icon: DatabaseZap, match: [] },
    { label: "Training", href: "/training/classifications", icon: GraduationCap, match: ["/training"] },
    { label: "Programme", href: "/programme", icon: CalendarRange, match: [] },
    { label: "Attendance", href: "/squadron/attendance", icon: CalendarCheck, match: [] },
    { label: "Marking", href: "/assessments/inspection", icon: ClipboardCheck, match: ["/assessments"] },
  ],
  snco: NCO_TEAM,
  nco: NCO_TEAM,
};

/** The tabs for a role, minus any it can't reach (the same rule as the sidebar). */
export function mobileTabsFor(role: string | undefined): MobileTab[] {
  const tabs = MOBILE_TABS[role as keyof typeof MOBILE_TABS] ?? [HOME];
  return tabs.filter((t) => canAccess(role, t.href));
}

/** Which tab the current page belongs to, or null (it's only in the sidebar). */
export function activeMobileTab(pathname: string, tabs: MobileTab[]): MobileTab | null {
  let best: { tab: MobileTab; len: number } | null = null;
  for (const tab of tabs) {
    for (const prefix of [tab.href, ...tab.match]) {
      if (!isLinkActive(pathname, prefix)) continue;
      if (!best || prefix.length > best.len) best = { tab, len: prefix.length };
    }
  }
  return best?.tab ?? null;
}

export function isGroup(item: NavItem): item is NavGroup {
  return item.kind === "group";
}

export function isLinkActive(pathname: string, href: string, exact = false): boolean {
  if (href === "/" || exact) return pathname === href;
  return pathname === href || pathname.startsWith(href + "/");
}

export function isGroupActive(pathname: string, group: NavGroup): boolean {
  return group.links.some((l) => isLinkActive(pathname, l.href));
}

/** The sections a signed-in user should see, with every link they can't reach removed. */
export function visibleSections(
  role: string | undefined,
  email: string | undefined,
  oc = false
): NavSection[] {
  const isOwner = (email ?? "").toLowerCase() === OWNER_EMAIL.toLowerCase();
  const canSee = (item: { ownerOnly?: boolean; ocOnly?: boolean }) =>
    (!item.ownerOnly || isOwner) && (!item.ocOnly || oc);
  const keepLink = (l: NavLink) =>
    canSee(l) && canAccess(role, l.href) && !(l.hideForStaff && role === "staff");

  return NAV_SECTIONS.filter(canSee)
    .map((section) => ({
      ...section,
      items: section.items.flatMap<NavItem>((item) => {
        if (isGroup(item)) {
          const links = item.links.filter(keepLink);
          return links.length ? [{ ...item, links }] : [];
        }
        return keepLink(item) ? [item] : [];
      }),
    }))
    .filter((s) => s.items.length > 0);
}

/** Every reachable link flattened, with the section/group path it lives under — for the palette. */
export function flattenLinks(sections: NavSection[]): Array<NavLink & { path: string[] }> {
  return sections.flatMap((section) =>
    section.items.flatMap((item) => {
      const base = section.label ? [section.label] : [];
      if (isGroup(item)) return item.links.map((l) => ({ ...l, path: [...base, item.label] }));
      return [{ ...item, path: base }];
    })
  );
}

export type Crumb = { label: string; href?: string };

/** Pages reachable only from menus (not the sidebar), so the trail still names them. */
const UNLISTED_PAGES: Record<string, string> = {
  "/settings": "Settings",
};

/**
 * Record pages that live beside their list rather than under it (/cadets/1234
 * next to /cadets/overview), so prefix matching alone finds no trail for them.
 */
const DETAIL_PARENTS: Array<[prefix: string, listHref: string]> = [["/cadets/", "/cadets/overview"]];

/**
 * Breadcrumb trail for the header, from the deepest nav link that matches the
 * current path. Pages deeper than any nav link (e.g. /cadets/1234) get the
 * nearest ancestor and a trailing "…" the page itself replaces with a title.
 */
export function breadcrumbsFor(pathname: string): Crumb[] {
  let best: { crumbs: Crumb[]; len: number } | null = null;
  for (const link of flattenLinks(NAV_SECTIONS)) {
    if (!isLinkActive(pathname, link.href) || link.href.length <= (best?.len ?? -1)) continue;
    const crumbs: Crumb[] = [
      ...link.path.map((label) => ({ label })),
      { label: link.label, href: link.href },
    ];
    best = { crumbs, len: link.href.length };
  }
  if (!best) {
    const label = UNLISTED_PAGES[pathname];
    if (label) return [{ label }];
    const parent = DETAIL_PARENTS.find(([prefix]) => pathname.startsWith(prefix));
    // Recurse on the list page; with a trailing segment it comes back linked.
    return parent ? breadcrumbsFor(`${parent[1]}/_`) : [];
  }
  const exact = best.crumbs[best.crumbs.length - 1].href === pathname;
  return exact ? best.crumbs.map((c, i, a) => (i === a.length - 1 ? { label: c.label } : c)) : best.crumbs;
}
