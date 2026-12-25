import type { CompanyInput, CustomerInput, QuoteEventType, Unit } from "@ai-quotes/domain";

/** Everything here is invented: `.test` domains and 555-01XX phone numbers. */
export const DEMO_COMPANY: CompanyInput = {
  name: "Maple Harbor Renovations",
  locale: "en",
  currency: "USD",
  timeZone: "America/Chicago",
  validityDays: 30,
  taxes: [{ id: "sales-tax", name: "Sales tax", ratePpm: 82_500 }],
  deposit: { kind: "rate", ratePpm: 300_000 },
};

export const DEMO_USERS = [
  { name: "Riley Carter", role: "owner" },
  { name: "Sam Ortiz", role: "employee" },
] as const;

/** Name, unit, price and cost in cents, by category. */
export const DEMO_PRICES: Readonly<
  Record<string, readonly (readonly [name: string, unit: Unit, price: number, cost: number])[]>
> = {
  Demolition: [
    ["Remove drywall", "sq_ft", 185, 90],
    ["Remove tile floor", "sq_ft", 395, 210],
    ["Remove carpet and pad", "sq_ft", 110, 50],
    ["Remove kitchen cabinets", "linear_ft", 2_800, 1_500],
    ["Remove bathtub", "each", 32_500, 18_000],
    ["Debris haul away, one load", "each", 45_000, 29_000],
  ],
  Carpentry: [
    ["Frame interior wall", "linear_ft", 4_200, 2_350],
    ["Install interior door", "each", 38_500, 24_000],
    ["Install exterior door", "each", 92_500, 61_000],
    ["Install baseboard", "linear_ft", 725, 380],
    ["Install crown molding", "linear_ft", 1_250, 690],
    ["Build closet shelving", "linear_ft", 3_600, 1_900],
    ["Finish carpenter", "hour", 8_500, 5_200],
  ],
  Drywall: [
    ["Hang and finish drywall", "sq_ft", 375, 215],
    ["Patch small hole", "each", 9_500, 4_000],
    ["Patch large hole", "each", 18_500, 8_000],
    ["Texture ceiling", "sq_ft", 165, 85],
    ["Skim coat wall", "sq_ft", 210, 115],
  ],
  Painting: [
    ["Paint walls, two coats", "sq_ft", 240, 120],
    ["Paint ceiling", "sq_ft", 195, 95],
    ["Paint trim", "linear_ft", 310, 160],
    ["Paint interior door", "each", 11_000, 5_500],
    ["Paint cabinets", "each", 14_500, 7_800],
    ["Exterior painting", "sq_ft", 325, 180],
    ["Wallpaper removal", "sq_ft", 220, 130],
  ],
  Flooring: [
    ["Install luxury vinyl plank", "sq_ft", 695, 430],
    ["Install hardwood floor", "sq_ft", 1_250, 840],
    ["Install laminate floor", "sq_ft", 560, 335],
    ["Install ceramic floor tile", "sq_ft", 1_180, 705],
    ["Refinish hardwood floor", "sq_ft", 475, 260],
    ["Level subfloor", "sq_ft", 340, 185],
    ["Install carpet", "sq_ft", 525, 345],
  ],
  Bathroom: [
    ["Install bathtub", "each", 128_000, 86_000],
    ["Install shower tile", "sq_ft", 2_150, 1_290],
    ["Waterproof shower walls", "sq_ft", 825, 420],
    ["Install vanity", "each", 64_500, 39_000],
    ["Install toilet", "each", 38_000, 22_500],
    ["Install glass shower door", "each", 145_000, 98_000],
    ["Install exhaust fan", "each", 34_500, 19_000],
  ],
  Kitchen: [
    ["Install base cabinets", "linear_ft", 24_500, 16_800],
    ["Install wall cabinets", "linear_ft", 19_800, 13_500],
    ["Install quartz countertop", "sq_ft", 9_800, 6_700],
    ["Install tile backsplash", "sq_ft", 2_400, 1_380],
    ["Install kitchen sink", "each", 42_500, 25_000],
    ["Install range hood", "each", 39_500, 23_000],
    ["Install dishwasher", "each", 27_500, 15_000],
  ],
  "Plumbing and electrical": [
    ["Plumber", "hour", 12_500, 8_200],
    ["Electrician", "hour", 11_500, 7_600],
    ["Replace faucet", "each", 24_500, 13_500],
    ["Install recessed light", "each", 18_500, 10_200],
    ["Install light fixture", "each", 14_500, 7_500],
    ["Add outlet", "each", 21_000, 11_500],
  ],
  Exterior: [
    ["Build deck", "sq_ft", 4_200, 2_750],
    ["Install fence", "linear_ft", 5_800, 3_700],
    ["Replace window", "each", 78_000, 53_000],
    ["Install gutter", "linear_ft", 1_450, 820],
  ],
  General: [
    ["General labor", "hour", 5_500, 3_300],
    ["Site protection and daily cleanup", "lump_sum", 35_000, 19_000],
    ["Permit handling", "lump_sum", 27_500, 12_000],
    ["Design consultation", "hour", 9_500, 4_500],
  ],
};

export const DEMO_CUSTOMERS: readonly CustomerInput[] = [
  ["Jordan Blake", "jordan.blake@example.test", "555-0101", "12 Alder Street"],
  ["Casey Nguyen", "casey.nguyen@example.test", "555-0102", "480 Birch Avenue, Unit 3"],
  ["María Fernández", "maria.fernandez@example.test", "555-0103", "77 Cedar Lane"],
  ["Taylor Brooks", "taylor.brooks@example.test", "555-0104", "1509 Dogwood Drive"],
  ["Oak Street Dental", "office@oakstreetdental.test", "555-0105", "200 Oak Street"],
  ["Iñaki Muñoz", "inaki.munoz@example.test", "555-0106", "34 Elm Court"],
  ["Harper Quinn", null, "555-0107", "908 Fir Road"],
  ["Lakeside Coffee", "hello@lakesidecoffee.test", "555-0108", "5 Pier Walk"],
].map(([name, email, phone, address]) => ({
  name: name ?? "",
  email: email ?? null,
  phone: phone ?? null,
  address: address ?? "",
  notes: "",
}));

export interface DemoQuote {
  /** Position in `DEMO_CUSTOMERS`. */
  readonly customer: number;
  readonly title: string;
  readonly notes?: string;
  readonly privateNotes?: string;
  readonly daysAgo: number;
  /** Item name and quantity in thousandths. A name that is not in the list has no price. */
  readonly lines: readonly (readonly [name: string, quantity: number])[];
  /** Names of the lines the customer decides about, and whether they added them. */
  readonly optional?: Readonly<Record<string, boolean>>;
  /** Asked by the customer, and not answered yet. */
  readonly question?: string;
  readonly discountPpm?: number;
  /** What happened after it was written, and how many days ago. */
  readonly story: readonly (readonly [event: QuoteEventType, daysAgo: number])[];
}

export const DEMO_QUOTES: readonly DemoQuote[] = [
  {
    customer: 3,
    title: "Backyard deck",
    daysAgo: 75,
    lines: [["Build deck", 223_000], ["Permit handling", 1_000], ["General labor", 6_000]],
    // Two days past the last one: a change of clocks can move a date by one.
    story: [["send", 74], ["view", 73], ["expire", 42]],
  },
  {
    customer: 0,
    title: "Hall bathroom remodel",
    notes: "Tile and fixtures as chosen in the showroom.",
    daysAgo: 60,
    lines: [
      ["Remove bathtub", 1_000],
      ["Remove tile floor", 48_000],
      ["Waterproof shower walls", 86_000],
      ["Install shower tile", 86_000],
      ["Install ceramic floor tile", 48_000],
      ["Install bathtub", 1_000],
      ["Install vanity", 1_000],
      ["Install toilet", 1_000],
      ["Plumber", 7_500],
      ["Debris haul away, one load", 1_000],
    ],
    story: [["send", 59], ["view", 58], ["accept", 56]],
  },
  {
    customer: 4,
    title: "Waiting room repaint",
    privateNotes: "Work after 6 pm only.",
    daysAgo: 48,
    lines: [["Paint walls, two coats", 1_240_000], ["Paint ceiling", 620_000], ["Paint trim", 210_000]],
    discountPpm: 50_000,
    story: [["send", 47], ["view", 47], ["accept", 44]],
  },
  {
    customer: 6,
    title: "Fence replacement",
    daysAgo: 40,
    lines: [["Install fence", 145_000], ["Debris haul away, one load", 2_000]],
    story: [["send", 39], ["view", 38], ["decline", 36]],
  },
  {
    customer: 1,
    title: "Living room floor",
    daysAgo: 33,
    lines: [["Remove carpet and pad", 310_000], ["Level subfloor", 80_000], ["Install luxury vinyl plank", 310_000], ["Install baseboard", 72_000]],
    optional: { "Install baseboard": true },
    // Sent, changed at the customer's request and sent again as version 2.
    story: [["send", 32], ["view", 31], ["revise", 30], ["send", 30], ["view", 29], ["accept", 27]],
  },
  {
    customer: 2,
    title: "Kitchen refresh",
    notes: "Appliances are supplied by the customer.",
    // Three days from its last valid day, so the demo starts with a reminder in its mailbox.
    daysAgo: 28,
    lines: [
      ["Paint cabinets", 22_000],
      ["Install quartz countertop", 46_500],
      ["Install tile backsplash", 34_000],
      ["Install kitchen sink", 1_000],
      ["Replace faucet", 1_000],
      ["Install recessed light", 6_000],
    ],
    optional: { "Replace faucet": false, "Install recessed light": false },
    story: [["send", 27], ["view", 26]],
  },
  {
    customer: 7,
    title: "Counter and lighting",
    daysAgo: 11,
    lines: [["Install quartz countertop", 28_000], ["Install light fixture", 5_000], ["Electrician", 6_500]],
    discountPpm: 30_000,
    question: "We are closed on Mondays. Could you do the counter on a Monday?",
    story: [["send", 10], ["view", 9]],
  },
  {
    customer: 5,
    title: "Two bedroom repaint",
    daysAgo: 6,
    lines: [["Paint walls, two coats", 860_000], ["Paint interior door", 4_000], ["Patch small hole", 5_000]],
    story: [["send", 5]],
  },
  {
    customer: 0,
    title: "Front windows",
    daysAgo: 3,
    lines: [["Replace window", 5_000], ["Paint trim", 90_000]],
    story: [["send", 2]],
  },
  {
    customer: 3,
    title: "Basement finishing",
    daysAgo: 2,
    lines: [["Frame interior wall", 64_000], ["Hang and finish drywall", 1_020_000], ["Add outlet", 9_000], ["Install laminate floor", 540_000]],
    story: [],
  },
  {
    customer: 2,
    title: "Laundry room",
    privateNotes: "Ask the supplier for the price of the custom bench.",
    daysAgo: 1,
    lines: [["Install ceramic floor tile", 62_000], ["Custom storage bench", 1_000]],
    story: [],
  },
  {
    customer: 1,
    title: "Guest room",
    daysAgo: 0,
    lines: [],
    story: [],
  },
];
